"""Tests de la API REST por turnos (docs/api-spec.md, work truco-api-webapp)."""
import time

import pytest
from fastapi.testclient import TestClient

from truco.api import app, get_session


@pytest.fixture()
def client():
    return TestClient(app)


def _wait_finished(client, match_id, timeout=10.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        state = client.get(f"/matches/{match_id}/state").json()
        if state["finished"]:
            return state
        time.sleep(0.01)
    raise AssertionError("La partida no terminó a tiempo")


def _pending_player(client, match_id, names):
    """Primer jugador web con decisión pendiente (o None)."""
    for name in names:
        state = client.get(f"/matches/{match_id}/state",
                           params={"player": name}).json()
        pend = state["you"]["pending"]
        if pend is not None:
            return name, state
    return None, None


# ------------------------------------------------------- api-crear-partida


def test_crear_partida_1v1_devuelve_id_y_estado(client):
    r = client.post("/matches", json={
        "mode": "1v1", "target_score": 15,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    assert r.status_code == 201
    data = r.json()
    assert data["match_id"] and data["mode"] == "1v1"
    assert data["target_score"] == 15
    assert data["players"] == ["A", "B"]
    assert data["flor_enabled"] is False
    assert data["state"]["flor_enabled"] is False
    # El reparto ocurre en el hilo de la partida: se espera a que el estado lo refleje.
    deadline = time.time() + 5
    while time.time() < deadline:
        state = client.get(f"/matches/{data['match_id']}/state",
                           params={"player": "A"}).json()
        if len(state["you"]["hand"]) == 3:
            break
        time.sleep(0.01)
    assert len(state["you"]["hand"]) == 3  # mano inicial repartida


def test_crear_partida_puede_habilitar_variante_con_flor(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "engine": "deterministic",
        "flor_enabled": True,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    assert r.status_code == 201
    assert r.json()["state"]["flor_enabled"] is True


def test_historial_de_jugadas_conserva_orden_y_oculta_cartas_tapadas(client):
    created = client.post("/matches", json={
        "mode": "1v1", "players": [{"name": "A"}, {"name": "B"}],
    }).json()
    match_id = created["match_id"]
    match = get_session(match_id).match
    match.game_events.extend([
        {"id": 1, "hand": 1, "type": "card.played", "player": "A",
         "card": {"palo": "oro", "numero": 7}, "face_down": True},
        {"id": 2, "hand": 1, "type": "score.awarded", "team": "A",
         "points": 2, "after": 2},
    ])
    own = client.get(f"/matches/{match_id}/state", params={"player": "A"}).json()
    rival = client.get(f"/matches/{match_id}/state", params={"player": "B"}).json()
    assert [event["id"] for event in own["game_events"][-2:]] == [1, 2]
    assert own["game_events"][-2]["card"] == {"palo": "oro", "numero": 7}
    assert rival["game_events"][-2]["card"] == {"tapada": True}


def test_crear_partida_2v2_alternando_equipos(client):
    r = client.post("/matches", json={
        "mode": "2v2",
        "players": [{"name": n} for n in ("A1", "B1", "A2", "B2")],
    })
    assert r.status_code == 201
    teams = {t["name"]: t["players"] for t in r.json()["state"]["teams"]}
    assert teams["Equipo 1"] == ["A1", "A2"]
    assert teams["Equipo 2"] == ["B1", "B2"]


def test_crear_partida_1v1_usa_nombres_de_jugadores_como_equipos(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "engine": "deterministic",
        "players": [{"name": "A"}, {"name": "B"}],
        "team_names": ["Rosario", "Mendoza"],
    })
    assert r.status_code == 201
    assert [team["name"] for team in r.json()["state"]["teams"]] == ["A", "B"]


def test_crear_partida_2v2_usa_nombres_de_equipo_personalizados(client):
    r = client.post("/matches", json={
        "mode": "2v2",
        "engine": "deterministic",
        "players": [{"name": n} for n in ("A1", "B1", "A2", "B2")],
        "team_names": ["Rosario", "Mendoza"],
    })
    assert r.status_code == 201
    assert [team["name"] for team in r.json()["state"]["teams"]] == [
        "Rosario", "Mendoza",
    ]


@pytest.mark.parametrize("payload", [
    {"mode": "3v3", "players": [{"name": "A"}, {"name": "B"}]},
    {"mode": "1v1", "players": [{"name": "A"}]},                # faltan jugadores
    {"mode": "1v1", "target_score": 20,
     "players": [{"name": "A"}, {"name": "B"}]},                # target inválido
    {"mode": "1v1",
     "players": [{"name": "A"}, {"name": "A"}]},                # duplicados
])
def test_creacion_invalida_es_422(client, payload):
    assert client.post("/matches", json=payload).status_code == 422


# ------------------------------------------------------- api-llm-pluggable


def test_agente_con_provider_mock_por_defecto(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "players": [{"name": "A", "kind": "web"},
                    {"name": "B", "kind": "agent"}],
    })
    assert r.status_code == 201  # provider default "mock", sin CLI externo


def test_agente_con_provider_desconocido_es_422(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "players": [{"name": "A", "kind": "web"},
                    {"name": "B", "kind": "agent", "provider": "not-a-provider"}],
    })
    assert r.status_code == 422
    assert "not-a-provider" in r.json()["detail"]


def test_agente_con_bluff_level_mentiroso_es_valido(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "players": [{"name": "A", "kind": "web"},
                    {"name": "B", "kind": "agent", "bluff_level": "mentiroso"}],
    })
    assert r.status_code == 201


def test_agente_con_bluff_level_invalido_es_422(client):
    r = client.post("/matches", json={
        "mode": "1v1",
        "players": [{"name": "A", "kind": "web"},
                    {"name": "B", "kind": "agent", "bluff_level": "no-existe"}],
    })
    assert r.status_code == 422
    assert "bluff_level" in r.json()["detail"]


def test_agente_con_provider_real_no_crashea_la_creacion(client, monkeypatch):
    # El adaptador se construye (no shellea nada todavía en __init__); el
    # partido arranca igual. Se mockea subprocess para no depender de (ni
    # invocar de verdad) el CLI de claude en el entorno de test.
    import subprocess

    monkeypatch.setattr(
        subprocess, "run",
        lambda *a, **k: subprocess.CompletedProcess(args=[], returncode=0, stdout="jugar")
    )
    r = client.post("/matches", json={
        "mode": "1v1",
        "players": [{"name": "A", "kind": "web"},
                    {"name": "B", "kind": "agent", "provider": "claude"}],
    })
    assert r.status_code == 201


# ---------------------------------------------------- api-estado-visible


def test_estado_visible_no_expone_cartas_rivales(client):
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 123,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    match_id = r.json()["match_id"]
    session = get_session(match_id)
    p_a, p_b = session.match.players

    for viewer, other in (("A", p_b), ("B", p_a)):
        state = client.get(f"/matches/{match_id}/state",
                           params={"player": viewer}).json()
        own = {(c["palo"], c["numero"]) for c in state["you"]["hand"]}
        assert len(own) == 3
        # las cartas del rival no aparecen en ninguna parte de la respuesta
        body = str(state)
        for c in other.hand:
            assert f"'{c.palo}', {c.numero}" not in body


def test_estado_de_jugador_inexistente_es_404(client):
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 1,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    assert client.get(f"/matches/{mid}/state",
                      params={"player": "Zoe"}).status_code == 404
    assert client.get("/matches/no-existe/state").status_code == 404


# ------------------------------------------------------------ api-acciones


def test_accion_fuera_de_turno_es_409(client):
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 5,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    session = get_session(mid)
    no_mano = session.match.players[1 - session.match.mano_index].name
    r = client.post(f"/matches/{mid}/actions", json={
        "player": no_mano, "respond": "paso"})
    assert r.status_code in (409, 422)  # o no le toca (409) o no es oferta (422)
    if r.status_code == 409:
        assert "pendiente" in r.json()["detail"]


def test_asesor_usa_estado_visible_y_decision_vigente(client, monkeypatch):
    created = client.post("/matches", json={
        "mode": "1v1", "seed": 5, "engine": "deterministic",
        "players": [{"name": "A"}, {"name": "B"}],
    }).json()
    mid = created["match_id"]
    player, state = _pending_player(client, mid, ["A", "B"])
    assert player is not None
    get_session(mid).engine_config = {"kind": "llm", "provider": "claude", "model": "sonnet"}
    pending = state["you"]["pending"]
    prompts = []
    configured = []

    class Advisor:
        last_decision = {"source": "model"}

        def decide(self, prompt, options):
            prompts.append((prompt, options))
            return options[0]

    def build(provider, model=None):
        configured.append((provider, model))
        return Advisor()

    monkeypatch.setattr("truco.api.build_llm_client", build)
    advice = client.post(f"/matches/{mid}/advice", json={
        "player": player, "decision_id": pending["id"],
    })
    assert advice.status_code == 200
    assert advice.json()["choice"] in pending["options"]
    assert advice.json()["decision_id"] == pending["id"]
    assert advice.json()["provider"] == "claude"
    assert configured == [("claude", "sonnet")]
    assert f"Sos {player}" in prompts[0][0]
    assert "Marcador:" in prompts[0][0]
    assert client.post(f"/matches/{mid}/advice", json={
        "player": player, "decision_id": "old-turn",
    }).status_code == 409
    other = "B" if player == "A" else "A"
    assert client.post(f"/matches/{mid}/advice", json={
        "player": other, "decision_id": pending["id"],
    }).status_code == 409


def test_asesor_no_publica_fallback_como_sugerencia(client, monkeypatch):
    created = client.post("/matches", json={
        "mode": "1v1", "seed": 5, "engine": "deterministic",
        "players": [{"name": "A"}, {"name": "B"}],
    }).json()
    mid = created["match_id"]
    player, state = _pending_player(client, mid, ["A", "B"])
    get_session(mid).engine_config = {"kind": "llm", "provider": "claude", "model": "sonnet"}

    class Advisor:
        last_decision = {"source": "fallback"}

        def decide(self, _prompt, options):
            return options[0]

    monkeypatch.setattr("truco.api.build_llm_client", lambda *_args, **_kwargs: Advisor())
    response = client.post(f"/matches/{mid}/advice", json={
        "player": player, "decision_id": state["you"]["pending"]["id"],
    })
    assert response.status_code == 503


def test_asesor_no_inventa_un_proveedor_si_no_hay_llm(client):
    created = client.post("/matches", json={
        "mode": "1v1", "seed": 5, "engine": "deterministic",
        "players": [{"name": "A"}, {"name": "B"}],
    }).json()
    mid = created["match_id"]
    player, state = _pending_player(client, mid, ["A", "B"])
    response = client.post(f"/matches/{mid}/advice", json={
        "player": player, "decision_id": state["you"]["pending"]["id"],
    })
    assert response.status_code == 422
    assert "No hay un LLM configurado" in response.json()["detail"]


def test_carta_ajena_es_422(client):
    from truco.cards import Card
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 5,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    session = get_session(mid)
    mano = session.match.players[session.match.mano_index]
    # carta que existe en el mazo pero no puede estar en la mano (reparto: 6 cartas)
    hand = {(c.palo, c.numero) for c in mano.controller.peek_hand()}
    fuera = next(Card(p, n) for p in ("oro", "copa", "basto", "espada")
                 for n in range(1, 13) if (p, n) not in hand
                 and n not in (8, 9))
    r = client.post(f"/matches/{mid}/actions", json={
        "player": mano.name, "action": "play_card",
        "card": {"palo": fuera.palo, "numero": fuera.numero}})
    assert r.status_code == 422
    assert "no está en la mano" in r.json()["detail"]


def test_respuesta_invalida_al_truco_es_422(client):
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 5,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    session = get_session(mid)
    mano = session.match.players[session.match.mano_index].name
    # mano canta truco directo (declinando envido con la misma carta)
    st = client.get(f"/matches/{mid}/state", params={"player": mano}).json()
    card = st["you"]["hand"][0]
    r = client.post(f"/matches/{mid}/actions", json={
        "player": mano, "action": "play_card", "card": card})
    assert r.status_code == 201 or r.status_code == 200
    # ahora el rival debe responder al truco; una basura debe ser rechazada
    otro = "A" if mano == "B" else "B"
    r = client.post(f"/matches/{mid}/actions", json={
        "player": otro, "respond": "quizas"})
    assert r.status_code == 422


def test_jugada_doble_concurrente_es_409(client):
    r = client.post("/matches", json={
        "mode": "1v1", "seed": 5,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    session = get_session(mid)
    mano = session.match.players[session.match.mano_index].name
    st = client.get(f"/matches/{mid}/state", params={"player": mano}).json()
    card = st["you"]["hand"][0]
    payload = {"player": mano, "action": "play_card", "card": card}
    r1 = client.post(f"/matches/{mid}/actions", json=payload)
    r2 = client.post(f"/matches/{mid}/actions", json=payload)
    assert r1.status_code == 200
    assert r2.status_code in (409, 422)


# ------------------------------------------------------ api-flujo-completo


def test_partida_completa_agentes_hasta_15_puntos(client):
    r = client.post("/matches", json={
        "mode": "1v1", "target_score": 15,
        "players": [{"name": "A", "kind": "agent", "seed": 1},
                    {"name": "B", "kind": "agent", "seed": 2}],
    })
    mid = r.json()["match_id"]
    final = _wait_finished(client, mid)
    assert final["winner"] is not None
    scores = {t["name"]: t["score"] for t in final["teams"]}
    assert max(scores.values()) >= 15


def test_partida_completa_solo_http_web_vs_web(client):
    r = client.post("/matches", json={
        "mode": "1v1", "target_score": 15, "seed": 42,
        "players": [{"name": "A"}, {"name": "B"}],
    })
    mid = r.json()["match_id"]
    nombres = ["A", "B"]

    for _ in range(5000):
        name, state = _pending_player(client, mid, nombres)
        if state is None:
            final = client.get(f"/matches/{mid}/state").json()
            assert final["finished"], "sin pendientes pero la partida sigue"
            break
        pend = state["you"]["pending"]
        if pend["decision"] == "offer":
            payload = {"player": name, "respond": "paso"}
        elif pend["decision"] == "response":
            payload = {"player": name, "respond": "no_quiero"}
        else:
            card = state["you"]["hand"][0]
            payload = {"player": name, "action": "play_card", "card": card}
        r = client.post(f"/matches/{mid}/actions", json=payload)
        # 409/422 transitorios: el motor aún no consumió la respuesta previa
        assert r.status_code in (200, 409, 422), r.json()
        time.sleep(0.002)
        final = client.get(f"/matches/{mid}/state").json()
        if final["finished"]:
            break
    else:
        raise AssertionError("la partida no terminó en 5000 jugadas")

    final = client.get(f"/matches/{mid}/state").json()
    assert final["winner"] in ("A", "B")
    scores = {t["name"]: t["score"] for t in final["teams"]}
    assert max(scores.values()) >= 15


def test_carta_tras_canto_aceptado_queda_pendiente_y_se_puede_jugar():
    """Tras cantar truco y que se acepte, el motor pide la carta aparte: debe
    publicarse como decisión pendiente para que la UI pueda jugarla."""
    import threading

    from truco.api import ActionRequest, CardIn, WebController, _validate_and_push
    from truco.cards import full_deck
    from truco.controller import VisibleState

    hand = full_deck()[:3]
    state = object.__new__(VisibleState)
    object.__setattr__(state, "hand_cards", hand)
    web = WebController("A")
    chosen = []
    t = threading.Thread(target=lambda: chosen.append(web.choose_card(state)))
    t.start()

    deadline = time.time() + 2
    while web.snapshot_pending() is None and time.time() < deadline:
        time.sleep(0.005)
    assert web.snapshot_pending()["decision"] == "card"

    card = hand[1]
    _validate_and_push(web, ActionRequest(
        player="A", action="play_card",
        card=CardIn(palo=card.palo, numero=card.numero), tapada=True))
    t.join(timeout=2)
    assert chosen == [card]
    assert web.choose_face_down(state) is True
    assert web.snapshot_pending() is None


def test_envido_rival_interrumpe_carta_adelantada_sin_bloquear_respuesta():
    import threading

    from truco.api import ActionRequest, WebController, _validate_and_push
    from truco.cards import full_deck
    from truco.controller import VisibleState

    hand = full_deck()[:3]
    state = object.__new__(VisibleState)
    object.__setattr__(state, "hand_cards", hand)
    object.__setattr__(state, "call_history", ["envido"])
    web = WebController("A")
    chosen = []
    offer = threading.Thread(target=lambda: chosen.append(
        web.choose_action(state, ["envido", "real_envido", "falta_envido"])))
    offer.start()
    deadline = time.time() + 2
    while web.snapshot_pending() is None and time.time() < deadline:
        time.sleep(0.005)
    assert web.submit([("offer", "no_envido"), ("action", "jugar"),
                       ("card", (hand[0], False))])
    offer.join(timeout=2)
    assert chosen == ["no_envido"]

    response = threading.Thread(target=lambda: chosen.append(
        web.choose_call_response(state, "envido")))
    response.start()
    deadline = time.time() + 2
    while (web.snapshot_pending() or {}).get("decision") != "response" and time.time() < deadline:
        time.sleep(0.005)
    assert web.snapshot_pending()["decision"] == "response"
    _validate_and_push(web, ActionRequest(player="A", respond="quiero"))
    response.join(timeout=2)
    assert chosen == ["no_envido", "quiero"]
