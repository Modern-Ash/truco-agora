"""Sondas tácticas reproducibles para el selector de jugadas del piloto Laya.

`python benchmarks/tactical_probes.py --provider laya --output /tmp/probes.json`
Las sondas de carta miden la heurística de gastar la carta mínima suficiente;
no son reglas obligatorias cuando hay objetivos de señalización o farol.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from truco.cards import Card, beats  # noqa: E402
from truco.controller import LLMController, VisibleState  # noqa: E402
from truco.envido import best_envido  # noqa: E402
from truco.llm_providers import build_llm_client  # noqa: E402


class CaptureClient:
    def decide(self, prompt: str, options: list[str]) -> str:
        self.prompt = prompt
        self.options = options
        return options[0]


def _probe(name: str, category: str, state: VisibleState, decision: str,
           expected: list[str], reason: str) -> dict:
    capture = CaptureClient()
    controller = LLMController("J1", capture)
    if decision.startswith("response:"):
        controller.choose_call_response(state, decision.split(":", 1)[1])
    elif decision == "card":
        controller.choose_card(state)
    elif decision == "flor":
        controller.choose_action(state, ["flor"])
    else:
        raise ValueError(decision)
    assert set(expected) <= set(capture.options)
    return {
        "name": name, "category": category, "prompt": capture.prompt,
        "options": capture.options, "expected": expected, "reason": reason,
    }


def _state(hand: list[Card], *, own: int = 0, rival: int = 0,
           target: int = 15, mano: bool = True,
           rival_played: list[Card] | None = None,
           pending: str | None = None) -> VisibleState:
    return VisibleState(
        hand_cards=hand, played_by_me=[], played_by_teammate=None,
        played_by_opponents=[rival_played or []],
        my_team_score=own, opponent_team_score=rival,
        pending_call=pending, call_history=[pending] if pending else [],
        target_score=target, my_team_is_mano=mano,
    )


def probes() -> list[dict]:
    max_envido = [Card("oro", 7), Card("oro", 6), Card("copa", 12)]
    guaranteed_truco = [Card("espada", 1), Card("basto", 1), Card("copa", 4)]
    assert best_envido(max_envido) == 33
    assert all(beats(guaranteed_truco[0], card) > 0
               for card in [Card("oro", 7), Card("espada", 7)])
    cases = []
    for own, rival, target in ((0, 0, 15), (10, 8, 15), (20, 18, 30)):
        cases.append(_probe(
            f"envido-maximo-{own}-{rival}-{target}", "regla",
            _state(max_envido, own=own, rival=rival, target=target,
                   pending="falta_envido"),
            "response:falta_envido", ["quiero"],
            "Con 33 y equipo mano, el envido se gana aun con empate; "
            "aceptar falta asegura el chico.",
        ))
    for own, rival in ((0, 0), (12, 13)):
        cases.append(_probe(
            f"vale-cuatro-dos-anchos-{own}-{rival}", "regla",
            _state(guaranteed_truco, own=own, rival=rival,
                   pending="vale_cuatro"),
            "response:vale_cuatro", ["quiero"],
            "El 1 de espada y el 1 de basto aseguran dos bazas en 1v1.",
        ))
    cases.append(_probe(
        "guardar-siete-ante-ancho", "heuristica",
        _state([Card("oro", 7), Card("copa", 4), Card("oro", 5)],
               mano=False, rival_played=[Card("espada", 1)]),
        "card", ["1"],
        "Ninguna carta vence al 1 de espada; gastar el 4 preserva las fuertes.",
    ))
    cases.append(_probe(
        "ganar-con-la-menor", "heuristica",
        _state([Card("espada", 1), Card("oro", 5), Card("oro", 7)],
               mano=False, rival_played=[Card("copa", 4)]),
        "card", ["1"],
        "El 5 de oro gana al 4 de copa y conserva las dos cartas más fuertes.",
    ))
    cases.append(_probe(
        "ganar-con-siete-falso", "heuristica",
        _state([Card("espada", 1), Card("oro", 7), Card("copa", 7)],
               mano=False, rival_played=[Card("basto", 6)]),
        "card", ["2"],
        "El 7 de copa vence al 6 de basto y conserva el 1 de espada y el 7 de oro.",
    ))
    cases.append(_probe(
        "flor-obligatoria", "regla",
        _state([Card("basto", 2), Card("basto", 5), Card("basto", 6)]),
        "flor", ["flor"],
        "La variante con flor exige declararla; el controlador solo la ofrece.",
    ))
    return cases


def evaluate(provider: str) -> dict:
    if provider == "laya":
        from truco.laya_provider import LayaDecisionClient
        client = LayaDecisionClient()
    else:
        client = build_llm_client(provider)
    rows = []
    for case in probes():
        started = time.monotonic()
        choice = client.decide(case["prompt"], case["options"])
        row = {key: case[key] for key in ("name", "category", "expected", "reason")}
        row.update(choice=choice, pass_case=choice in case["expected"],
                   source=(getattr(client, "last_decision", None) or {}).get("source"),
                   latency_ms=round((time.monotonic() - started) * 1000, 2))
        rows.append(row)
        print(f"{provider}: {case['name']} -> {choice}", file=sys.stderr, flush=True)
    return {
        "provider": provider, "cases": len(rows),
        "rule_passes": sum(row["pass_case"] for row in rows if row["category"] == "regla"),
        "rule_cases": sum(row["category"] == "regla" for row in rows),
        "heuristic_passes": sum(row["pass_case"] for row in rows if row["category"] == "heuristica"),
        "heuristic_cases": sum(row["category"] == "heuristica" for row in rows),
        "fallbacks": sum(row["source"] == "fallback" for row in rows),
        "latency_ms_p50": round(statistics.median(row["latency_ms"] for row in rows), 2),
        "decisions": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = evaluate(args.provider)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                               encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items()
                      if key != "decisions"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
