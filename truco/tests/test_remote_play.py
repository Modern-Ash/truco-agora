"""Juego remoto: asientos reservados con token y partidas que sobreviven reinicios."""
import time

import pytest
from fastapi.testclient import TestClient

from truco import api
from truco.storage import Store, set_store

DOS_HUMANOS = {
    "mode": "1v1",
    "engine": "deterministic",
    "players": [{"name": "Papa", "kind": "web"}, {"name": "Hija", "kind": "web"}],
}


@pytest.fixture()
def store(tmp_path):
    s = Store(str(tmp_path / "truco.sqlite3"))
    set_store(s)
    yield s
    set_store(None)


@pytest.fixture()
def client(store):
    return TestClient(api.app)


def _wait(predicate, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.01)
    raise AssertionError("condición no alcanzada a tiempo")


def test_asiento_reservado_solo_responde_a_su_token(client):
    match_id = client.post("/matches", json=DOS_HUMANOS).json()["match_id"]

    papa = client.post(f"/matches/{match_id}/seats/Papa/claim").json()["token"]
    # Otro dispositivo no puede tomar ni espiar el asiento de Papá.
    assert client.post(f"/matches/{match_id}/seats/Papa/claim").status_code == 409
    assert client.get(f"/matches/{match_id}/state", params={"player": "Papa"}).status_code == 403
    assert client.post(f"/matches/{match_id}/actions",
                       json={"player": "Papa", "respond": "paso"}).status_code == 403

    # Con su token, Papá ve su mano y puede volver a reclamar (otra pestaña).
    headers = {"X-Seat-Token": papa}
    state = client.get(f"/matches/{match_id}/state", params={"player": "Papa"},
                       headers=headers).json()
    assert state["claimed_seats"] == ["Papa"]
    assert client.post(f"/matches/{match_id}/seats/Papa/claim",
                       headers=headers).json()["token"] == papa

    # La hija toma el asiento libre desde su dispositivo.
    assert client.post(f"/matches/{match_id}/seats/Hija/claim").status_code == 200


def test_solo_se_reservan_asientos_humanos(client):
    req = {**DOS_HUMANOS, "players": [{"name": "Papa", "kind": "web"},
                                      {"name": "Bot", "kind": "agent"}]}
    match_id = client.post("/matches", json=req).json()["match_id"]
    assert client.post(f"/matches/{match_id}/seats/Bot/claim").status_code == 404


def test_partida_se_reanuda_tras_reinicio_con_puntaje_y_asientos(client, store):
    match_id = client.post("/matches", json=DOS_HUMANOS).json()["match_id"]
    tokens = {name: client.post(f"/matches/{match_id}/seats/{name}/claim").json()["token"]
              for name in ("Papa", "Hija")}

    # Se juega una mano entera yéndose al mazo para llegar al punto de control.
    def pending(name):
        st = client.get(f"/matches/{match_id}/state", params={"player": name},
                        headers={"X-Seat-Token": tokens[name]}).json()
        return st if st["you"]["pending"] else None

    st = _wait(lambda: pending("Papa") or pending("Hija"))
    who = st["you"]["name"]
    decision = st["you"]["pending"]["decision"]
    body = {"player": who, "call": "irse_al_mazo"} if decision == "offer" \
        else {"player": who, "action": "irse_al_mazo"}
    assert client.post(f"/matches/{match_id}/actions", json=body,
                       headers={"X-Seat-Token": tokens[who]}).status_code == 200
    _wait(lambda: any(r[0] == match_id and r[2] and r[2]["hand_number"] == 1
                      for r in store.unfinished_matches()))

    # Reinicio simulado: se olvida la sesión en memoria y se restaura desde SQLite.
    with api._registry_lock:
        api._sessions.pop(match_id)
    api.restore_matches()

    restored = client.get(f"/matches/{match_id}/state", params={"player": "Papa"},
                          headers={"X-Seat-Token": tokens["Papa"]}).json()
    assert sum(t["score"] for t in restored["teams"]) >= 1
    assert any(e["type"] == "hand.end" for e in restored["game_events"])
    # Los asientos siguen reservados para sus dueños.
    assert client.post(f"/matches/{match_id}/seats/Papa/claim").status_code == 409
    _wait(lambda: len(client.get(f"/matches/{match_id}/state", params={"player": "Papa"},
                                 headers={"X-Seat-Token": tokens["Papa"]})
                      .json()["you"]["hand"]) == 3)


def test_con_espera_no_se_reparte_hasta_que_todos_los_humanos_esten(client):
    match_id = client.post("/matches", json={**DOS_HUMANOS, "wait_for_players": True}).json()["match_id"]
    papa = client.post(f"/matches/{match_id}/seats/Papa/claim").json()["token"]
    headers = {"X-Seat-Token": papa}

    time.sleep(0.3)
    st = client.get(f"/matches/{match_id}/state", params={"player": "Papa"}, headers=headers).json()
    assert st["waiting_for"] == ["Hija"]
    assert st["you"]["hand"] == [] and st["you"]["pending"] is None

    client.post(f"/matches/{match_id}/seats/Hija/claim")
    st = _wait(lambda: (lambda s: s if len(s["you"]["hand"]) == 3 else None)(
        client.get(f"/matches/{match_id}/state", params={"player": "Papa"}, headers=headers).json()))
    assert st["waiting_for"] == []


def test_sin_espera_la_partida_arranca_como_siempre(client):
    match_id = client.post("/matches", json=DOS_HUMANOS).json()["match_id"]
    _wait(lambda: len(client.get(f"/matches/{match_id}/state",
                                 params={"player": "Papa"}).json()["you"]["hand"]) == 3)
