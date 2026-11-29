"""Adaptador experimental de Laya para evaluar decisiones legales de agentes.

No se registra como proveedor de partidas: el piloto lo usa fuera de producción.
"""
from __future__ import annotations

import ast
import os
from typing import Any, Optional

from .llm_providers import deterministic_fallback


def _criteria(prompt: str, options: list[str]) -> dict[str, str]:
    """Da contexto de cartas a las opciones numéricas del controlador."""
    hand = None
    for line in prompt.splitlines():
        if line.startswith("Tu mano: "):
            try:
                hand = ast.literal_eval(line.removeprefix("Tu mano: "))
            except (SyntaxError, ValueError):
                pass
            break
    return {
        option: (
            f"Jugar la carta {hand[int(option)]}"
            if isinstance(hand, list) and option.isdigit()
            and int(option) < len(hand)
            else option.replace("_", " ")
        )
        for option in options
    }


class LayaDecisionClient:
    """Implementa `decide(prompt, options)` sin cargar Laya al importar el módulo."""

    def __init__(self, agent: Optional[Any] = None):
        if agent is None:
            import laya  # dependencia opcional; solo se carga al ejecutar el piloto
            # Los prompts de Truco están en español; evitar el checkpoint
            # clásico inglés y fijar el modelo usado en la comparación.
            agent = laya.Agent(os.getenv("TRUCO_LAYA_MODEL_PATH", "convaiinnovations/laya-multilingual"))
        self.agent = agent
        self.last_decision: Optional[dict] = None

    def decide(self, prompt: str, options: list[str]) -> str:
        if not options:
            raise ValueError("No hay opciones legales")
        result = self.agent.predict(prompt, {
            "move": {
                "type": "choice",
                "instructions": "Elegí la mejor jugada legal de Truco Argentino para este estado.",
                "criteria": _criteria(prompt, options),
            }
        })
        answer = result["answers"]["move"]
        choice = answer.get("choice")
        route = answer.get("route", "auto")
        if route != "auto" or choice not in options:
            choice = deterministic_fallback(prompt, options)
            self.last_decision = {
                "source": "fallback", "choice": choice, "attempts": 1,
                "reason": "model-abstained" if route != "auto" else "invalid-response",
            }
        else:
            self.last_decision = {
                "source": "model", "choice": choice, "attempts": 1,
                "reason": None,
            }
        return choice
