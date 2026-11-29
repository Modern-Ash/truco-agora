from benchmarks.decision_pilot import evaluate_cases, generate_cases, without_derived_context
from benchmarks.match_pilot import run_tournament
from benchmarks.tactical_probes import probes
from truco.laya_provider import LayaDecisionClient
from truco.llm_providers import deterministic_fallback


class FakeAgent:
    def __init__(self, answer):
        self.answer = answer
        self.questions = None

    def predict(self, _state, questions):
        self.questions = questions
        return {"answers": {"move": self.answer}}


def test_laya_adapter_maps_card_index_and_accepts_legal_choice():
    agent = FakeAgent({"choice": "1", "route": "auto"})
    client = LayaDecisionClient(agent)
    assert client.decide("Tu mano: ['1 de espada', '7 de oro']", ["0", "1"]) == "1"
    assert agent.questions["move"]["criteria"]["1"] == "Jugar la carta 7 de oro"
    assert client.last_decision["source"] == "model"


def test_laya_adapter_abstains_to_legal_reproducible_fallback():
    agent = FakeAgent({"choice": "truco", "route": "review"})
    client = LayaDecisionClient(agent)
    prompt = "Sos J1, jugando al Truco Argentino."
    options = ["jugar", "truco", "irse_al_mazo"]
    assert client.decide(prompt, options) == deterministic_fallback(prompt, options)
    assert client.last_decision["source"] == "fallback"
    assert client.last_decision["reason"] == "model-abstained"


def test_laya_adapter_rejects_choice_outside_legal_options():
    client = LayaDecisionClient(FakeAgent({"choice": "flor", "route": "auto"}))
    choice = client.decide("Sos J1", ["jugar", "truco"])
    assert choice in ["jugar", "truco"]
    assert client.last_decision["reason"] == "invalid-response"


def test_pilot_dataset_is_reproducible_and_covers_decision_types():
    rows = generate_cases(200)
    assert rows == generate_cases(200)
    assert {row["mode"] for row in rows} == {"1v1", "2v2"}
    assert sum(all(option.isdigit() for option in row["options"]) for row in rows) >= 50
    assert sum("quiero" in row["options"] for row in rows) >= 50
    assert sum("flor" in row["options"] for row in rows) >= 10
    result = evaluate_cases(rows)
    assert result["invalid_choices"] == 0
    assert result["same_as_baseline"] == 200


def test_context_ablation_preserves_options_and_removes_only_derived_lines():
    row = next(row for row in generate_cases(200)
               if "Tu tanto de envido: " in row["prompt"])
    ablated = without_derived_context(row)
    assert ablated["options"] == row["options"]
    assert ablated["id"] == row["id"]
    assert "Partida a " in row["prompt"]
    assert "Tu tanto de envido: " in row["prompt"]
    assert "Partida a " not in ablated["prompt"]
    assert "Tu tanto de envido: " not in ablated["prompt"]
    assert "Marcador:" in ablated["prompt"]


def test_tactical_probes_separate_guarantees_from_card_heuristics():
    cases = probes()
    assert sum(case["category"] == "regla" for case in cases) == 6
    assert sum(case["category"] == "heuristica" for case in cases) == 3
    assert all(set(case["expected"]) <= set(case["options"]) for case in cases)
    assert all("Partida a " in case["prompt"] for case in cases)
    assert all("Tu tanto de envido:" in case["prompt"]
               for case in cases if case["name"].startswith("envido-maximo"))
    assert all("Tu tanto de envido:" not in case["prompt"]
               for case in cases if case["name"].startswith("vale-cuatro"))


def test_paired_match_harness_swaps_seats_without_invalid_choices():
    result = run_tournament("mock", seeds=2)
    assert result["games"] == 4
    assert result["pilot_wins"] == 2
    assert result["pilot_invalid_choices"] == 0
    assert {score["pilot_first"] for score in result["scores"]} == {True, False}
