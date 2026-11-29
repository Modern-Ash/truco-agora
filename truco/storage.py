"""Persistencia SQLite de partidas y asientos reservados.

Cada partida guarda la solicitud con la que se creó y un punto de control al
terminar cada mano (puntajes, mano, historial). Al reiniciar el servicio la
partida se reconstruye desde ese punto: una mano interrumpida se vuelve a
repartir, pero el tanteador y el historial se conservan.

Los asientos humanos se reservan con un token secreto. Solo se guarda su hash:
quien lee la base no puede usurpar un asiento.

`TRUCO_DB_PATH` define el archivo. Sin la variable se usa una base en memoria,
de modo que tests y desarrollo local no escriben en disco.
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import threading
import time
from typing import Dict, List, Optional, Set, Tuple

DB_PATH_ENV = "TRUCO_DB_PATH"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    request_json TEXT NOT NULL,
    checkpoint_json TEXT,
    finished INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS seats (
    match_id TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    claimed_at REAL NOT NULL,
    PRIMARY KEY (match_id, name)
);
"""


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class Store:
    def __init__(self, path: str = ":memory:"):
        if path != ":memory:":
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.path = path
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        with self._lock:
            if path != ":memory:":
                self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.executescript(_SCHEMA)
            self._conn.commit()

    # -- partidas ---------------------------------------------------------
    def save_match(self, match_id: str, request: dict,
                   checkpoint: Optional[dict] = None,
                   finished: bool = False) -> None:
        now = time.time()
        with self._lock:
            self._conn.execute(
                """INSERT INTO matches (id, request_json, checkpoint_json, finished,
                                        created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?)
                   ON CONFLICT(id) DO UPDATE SET
                       checkpoint_json = excluded.checkpoint_json,
                       finished = excluded.finished,
                       updated_at = excluded.updated_at""",
                (match_id, json.dumps(request),
                 json.dumps(checkpoint) if checkpoint is not None else None,
                 int(finished), now, now),
            )
            self._conn.commit()

    def unfinished_matches(self) -> List[Tuple[str, dict, Optional[dict]]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, request_json, checkpoint_json FROM matches "
                "WHERE finished = 0 ORDER BY created_at"
            ).fetchall()
        return [(mid, json.loads(req), json.loads(cp) if cp else None)
                for mid, req, cp in rows]

    # -- asientos ---------------------------------------------------------
    def claim_seat(self, match_id: str, name: str,
                   token: Optional[str] = None) -> Optional[str]:
        """Reserva el asiento o confirma la reserva de quien tiene el token.

        Devuelve el token vigente, o None si el asiento es de otro.
        """
        with self._lock:
            row = self._conn.execute(
                "SELECT token_hash FROM seats WHERE match_id = ? AND name = ?",
                (match_id, name),
            ).fetchone()
            if row is not None:
                if token and secrets.compare_digest(row[0], _hash(token)):
                    return token
                return None
            new_token = secrets.token_urlsafe(24)
            self._conn.execute(
                "INSERT INTO seats (match_id, name, token_hash, claimed_at) "
                "VALUES (?, ?, ?, ?)",
                (match_id, name, _hash(new_token), time.time()),
            )
            self._conn.commit()
            return new_token

    def seat_allows(self, match_id: str, name: str, token: Optional[str]) -> bool:
        """Un asiento libre admite a cualquiera; uno reservado, solo a su token."""
        with self._lock:
            row = self._conn.execute(
                "SELECT token_hash FROM seats WHERE match_id = ? AND name = ?",
                (match_id, name),
            ).fetchone()
        if row is None:
            return True
        return bool(token) and secrets.compare_digest(row[0], _hash(token))

    def claimed_seats(self, match_id: str) -> Set[str]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT name FROM seats WHERE match_id = ?", (match_id,)
            ).fetchall()
        return {name for (name,) in rows}


_store: Optional[Store] = None
_store_lock = threading.Lock()


def get_store() -> Store:
    global _store
    with _store_lock:
        if _store is None:
            _store = Store(os.getenv(DB_PATH_ENV) or ":memory:")
        return _store


def set_store(store: Optional[Store]) -> None:
    """Reemplaza la base activa (tests)."""
    global _store
    with _store_lock:
        _store = store


def match_checkpoint(match) -> dict:
    """Estado mínimo para reanudar una partida al comienzo de la próxima mano."""
    return {
        "scores": [team.score for team in match.teams],
        "mano_index": match.mano_index,
        "hand_number": match.hand_number,
        "winner_team": (match.teams.index(match.winner_team)
                        if match.winner_team is not None else None),
        "game_events": list(match.game_events),
        "played_history": [
            {name: [[{"palo": c.palo, "numero": c.numero}, bool(fd)] for c, fd in cards]
             for name, cards in hand.items()}
            for hand in match.played_history
        ],
        # Cartas de la última mano: el próximo reparto las pasa al historial.
        "last_played": {
            p.name: [[{"palo": c.palo, "numero": c.numero}, bool(fd)]
                     for c, fd in zip(p.played, p.face_down)]
            for p in match.players
        },
    }


def restore_checkpoint(match, checkpoint: Dict) -> None:
    from truco.cards import Card

    def cards(pairs):
        return [(Card(c["palo"], c["numero"]), bool(fd)) for c, fd in pairs]

    for team, score in zip(match.teams, checkpoint["scores"]):
        team.score = score
    match.mano_index = checkpoint["mano_index"]
    match.hand_number = checkpoint["hand_number"]
    winner = checkpoint.get("winner_team")
    match.winner_team = match.teams[winner] if winner is not None else None
    match.game_events = list(checkpoint["game_events"])
    match.played_history = [
        {name: cards(pairs) for name, pairs in hand.items()}
        for hand in checkpoint["played_history"]
    ]
    for p in match.players:
        last = cards(checkpoint.get("last_played", {}).get(p.name, []))
        p.played = [c for c, _ in last]
        p.face_down = [fd for _, fd in last]
