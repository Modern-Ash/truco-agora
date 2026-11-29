export function seatKey(matchId) {
  return `truco:seat:${matchId}`;
}

export function spectatorKey(matchId) {
  return `truco:spectator:${matchId}`;
}

export function matchConfigKey(matchId) {
  return `truco:config:${matchId}`;
}

// Token secreto del asiento reservado en este dispositivo (ver truco/storage.py).
export function seatTokenKey(matchId, player) {
  return `truco:token:${matchId}:${player}`;
}

export function seatToken(matchId, player) {
  return player ? localStorage.getItem(seatTokenKey(matchId, player)) : null;
}
