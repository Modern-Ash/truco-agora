"""Partidas emparejadas para comparar jugadores sin tocar producción.

Ejemplo: .venv/bin/python benchmarks/match_pilot.py --provider mock --seeds 10
Con Laya instalado: python benchmarks/match_pilot.py --provider laya --seeds 10
"""
from __future__ import annotations

import argparse
import json
import random
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from truco.controller import LLMController  # noqa: E402
from truco.engine import Match, Player, Team  # noqa: E402
from truco.llm_providers import build_llm_client, deterministic_fallback  # noqa: E402


class MeasuredClient:
    def __init__(self, inner=None):
        self.inner = inner
        self.latencies_ms: list[float] = []
        self.invalid_choices = 0
        self.fallbacks = 0

    def decide(self, prompt: str, options: list[str]) -> str:
        started = time.monotonic()
        choice = (deterministic_fallback(prompt, options)
                  if self.inner is None else self.inner.decide(prompt, options))
        self.latencies_ms.append((time.monotonic() - started) * 1000)
        self.invalid_choices += choice not in options
        self.fallbacks += bool(getattr(self.inner, "last_decision", None)
                               and self.inner.last_decision.get("source") == "fallback")
        return choice


def _client(provider: str):
    if provider == "mock":
        return MeasuredClient()
    if provider == "laya":
        from truco.laya_provider import LayaDecisionClient
        return MeasuredClient(LayaDecisionClient())
    return MeasuredClient(build_llm_client(provider))


def run_tournament(provider: str, seeds: int = 10, opponent: str = "mock",
                   starting_score: int = 0) -> dict:
    pilot = _client(provider)
    rival = _client(opponent)
    wins = 0
    scores = []
    for seed in range(1, seeds + 1):
        for pilot_first in (True, False):
            clients = [pilot, rival] if pilot_first else [rival, pilot]
            players = [
                Player(name, LLMController(name, client))
                for name, client in zip(("Jugador 1", "Jugador 2"), clients)
            ]
            teams = [Team(player.name, [player]) for player in players]
            for team in teams:
                team.score = starting_score
            for player, team in zip(players, teams):
                player.team = team
            match = Match(teams, target_score=15,
                          rng=random.Random(seed), flor_enabled=seed % 3 == 0)
            match.play_match()
            pilot_index = 0 if pilot_first else 1
            wins += match.winner_team is teams[pilot_index]
            scores.append({
                "seed": seed, "pilot_first": pilot_first,
                "pilot_score": teams[pilot_index].score,
                "opponent_score": teams[1 - pilot_index].score,
            })
            print(
                f"Partida {len(scores)}/{seeds * 2}: semilla {seed}, "
                f"piloto {'primero' if pilot_first else 'segundo'}, "
                f"puntos {teams[pilot_index].score}-{teams[1 - pilot_index].score}",
                file=sys.stderr, flush=True,
            )
    return {
        "provider": provider,
        "opponent": opponent,
        "target_score": 15,
        "starting_score": starting_score,
        "paired_seeds": seeds,
        "games": seeds * 2,
        "pilot_wins": wins,
        "pilot_win_rate": round(wins / (seeds * 2), 3),
        "pilot_decisions": len(pilot.latencies_ms),
        "pilot_invalid_choices": pilot.invalid_choices,
        "pilot_fallbacks": pilot.fallbacks,
        "pilot_latency_ms_p50": round(statistics.median(pilot.latencies_ms), 2),
        "pilot_latency_ms_p95": round(sorted(pilot.latencies_ms)[
            min(len(pilot.latencies_ms) - 1, int((len(pilot.latencies_ms) - 1) * .95))], 2),
        "opponent_decisions": len(rival.latencies_ms),
        "opponent_invalid_choices": rival.invalid_choices,
        "opponent_fallbacks": rival.fallbacks,
        "opponent_latency_ms_p50": round(statistics.median(rival.latencies_ms), 2),
        "opponent_latency_ms_p95": round(sorted(rival.latencies_ms)[
            min(len(rival.latencies_ms) - 1, int((len(rival.latencies_ms) - 1) * .95))], 2),
        "scores": scores,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", default="mock")
    parser.add_argument("--opponent", default="mock")
    parser.add_argument("--seeds", type=int, default=10)
    parser.add_argument("--starting-score", type=int, default=0)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.seeds <= 0:
        raise ValueError("--seeds debe ser positivo")
    if not 0 <= args.starting_score < 15:
        raise ValueError("--starting-score debe estar entre 0 y 14")
    result = run_tournament(args.provider, args.seeds, args.opponent,
                            args.starting_score)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                               encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key != "scores"},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
