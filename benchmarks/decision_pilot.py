"""Genera y reproduce decisiones visibles para el piloto Laya.

Ejemplos:
  .venv/bin/python benchmarks/decision_pilot.py generate --output /tmp/truco-cases.jsonl
  .venv/bin/python benchmarks/decision_pilot.py evaluate --input /tmp/truco-cases.jsonl
  .venv/bin/python benchmarks/decision_pilot.py evaluate --input /tmp/truco-cases.jsonl --provider laya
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


class RecordingClient:
    def __init__(self, rows: list[dict], seed: int, mode: str):
        self.rows = rows
        self.seed = seed
        self.mode = mode

    def decide(self, prompt: str, options: list[str]) -> str:
        choice = deterministic_fallback(prompt, options)
        self.rows.append({
            "id": len(self.rows) + 1,
            "seed": self.seed,
            "mode": self.mode,
            "player": prompt.splitlines()[0].split(",", 1)[0].removeprefix("Sos "),
            "prompt": prompt,
            "options": list(options),
            "baseline_choice": choice,
        })
        return choice


def generate_cases(min_decisions: int = 200) -> list[dict]:
    """Captura prompts/opciones desde partidas del motor, nunca manos rivales."""
    rows: list[dict] = []
    for seed in range(1, 201):
        mode = "2v2" if seed % 2 == 0 else "1v1"
        count = 4 if mode == "2v2" else 2
        client = RecordingClient(rows, seed, mode)
        players = [
            Player(f"J{i + 1}", LLMController(f"J{i + 1}", client))
            for i in range(count)
        ]
        teams = [
            Team(f"Equipo {side + 1}", players[side::2])
            for side in range(2)
        ]
        for side, team in enumerate(teams):
            for player in players[side::2]:
                player.team = team
        match = Match(teams, target_score=15, rng=random.Random(seed),
                      flor_enabled=seed % 3 == 0)
        match.players = players
        match.play_match()
    if len(rows) < min_decisions:
        raise RuntimeError(f"Solo se generaron {len(rows)} decisiones")
    # Muestreo reproducible: no dejar que las primeras manos (a menudo ganadas
    # por falta envido) consuman todo el dataset y oculten cartas/flor.
    rng = random.Random(2026)
    flor = [row for row in rows if "flor" in row["options"]]
    cards = [row for row in rows if all(option.isdigit() for option in row["options"])]
    responses = [row for row in rows if "quiero" in row["options"] and row not in flor]
    selected = []
    for pool, target in ((flor, min_decisions // 20),
                         (cards, min_decisions // 4),
                         (responses, min_decisions // 4)):
        selected.extend(rng.sample(pool, min(len(pool), target)))
    selected_ids = {row["id"] for row in selected}
    remaining = [row for row in rows if row["id"] not in selected_ids]
    selected.extend(rng.sample(remaining, min_decisions - len(selected)))
    rng.shuffle(selected)
    return [{**row, "id": index + 1} for index, row in enumerate(selected)]


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int((len(ordered) - 1) * fraction))]


def without_derived_context(row: dict) -> dict:
    """Ablación pareada: conserva el estado y quita solo las líneas nuevas."""
    prompt = "\n".join(
        line for line in row["prompt"].splitlines()
        if not line.startswith(("Partida a ", "Tu tanto de envido: "))
    )
    return {
        **row,
        "prompt": prompt,
        "baseline_choice": deterministic_fallback(prompt, row["options"]),
    }


def evaluate_cases(rows: list[dict], provider: str = "mock",
                   include_decisions: bool = False) -> dict:
    if provider == "laya":
        from truco.laya_provider import LayaDecisionClient
        client = LayaDecisionClient()
    elif provider != "mock":
        client = build_llm_client(provider)
    else:
        client = None
    latencies = []
    invalid = 0
    fallback = 0
    same_as_baseline = 0
    decisions = []
    for index, row in enumerate(rows, 1):
        start = time.monotonic()
        choice = (deterministic_fallback(row["prompt"], row["options"])
                  if client is None else client.decide(row["prompt"], row["options"]))
        duration_ms = (time.monotonic() - start) * 1000
        latencies.append(duration_ms)
        invalid += choice not in row["options"]
        same_as_baseline += choice == row["baseline_choice"]
        source = (getattr(client, "last_decision", None) or {}).get("source", "mock")
        fallback += source == "fallback"
        if include_decisions:
            decisions.append({"id": row["id"], "choice": choice,
                              "source": source, "latency_ms": round(duration_ms, 2)})
        if index % 25 == 0 or index == len(rows):
            print(f"{provider}: {index}/{len(rows)} decisiones", file=sys.stderr, flush=True)
    result = {
        "provider": provider,
        "cases": len(rows),
        "invalid_choices": invalid,
        "fallbacks": fallback,
        "same_as_baseline": same_as_baseline,
        "latency_ms_p50": round(statistics.median(latencies), 2),
        "latency_ms_p95": round(_percentile(latencies, .95), 2),
    }
    if include_decisions:
        result["decisions"] = decisions
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    generate = sub.add_parser("generate")
    generate.add_argument("--output", type=Path, required=True)
    generate.add_argument("--min-decisions", type=int, default=200)
    evaluate = sub.add_parser("evaluate")
    evaluate.add_argument("--input", type=Path, required=True)
    evaluate.add_argument("--provider", default="mock")
    evaluate.add_argument("--limit", type=int, help="Cantidad de casos para una prueba corta")
    evaluate.add_argument("--output", type=Path, help="Guardar resumen JSON")
    evaluate.add_argument("--include-decisions", action="store_true",
                          help="Guardar elección, fuente y latencia por estado en --output")
    evaluate.add_argument("--context", choices=("full", "legacy"), default="full",
                          help="Ablación: legacy quita mano, objetivo y tanto derivado")
    args = parser.parse_args()
    if args.command == "generate":
        rows = generate_cases(args.min_decisions)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n"
                                       for row in rows), encoding="utf-8")
        print(json.dumps({"cases": len(rows), "output": str(args.output)}))
    else:
        rows = [json.loads(line) for line in args.input.read_text(encoding="utf-8").splitlines()]
        if args.limit is not None:
            if args.limit <= 0:
                raise ValueError("--limit debe ser positivo")
            rows = rows[:args.limit]
        if args.context == "legacy":
            rows = [without_derived_context(row) for row in rows]
        if not rows:
            raise ValueError("El archivo de casos está vacío")
        result = evaluate_cases(rows, args.provider, args.include_decisions)
        result["context"] = args.context
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                                   encoding="utf-8")
        print(json.dumps({key: value for key, value in result.items()
                          if key != "decisions"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
