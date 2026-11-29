import { seatToken, seatTokenKey } from "./matchStorage.js";

const BASE = "";

async function req(path, options = {}, token = null) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["X-Seat-Token"] = token;
  const res = await fetch(`${BASE}${path}`, {
    headers,
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

export function createMatch({
  mode, target_score, players, seed,
  engine, engine_provider, engine_model, step_mode,
  team_names, team_bluff_levels, flor_enabled,
}) {
  return req("/matches", {
    method: "POST",
    body: JSON.stringify({
      mode, target_score, players, seed,
      engine, engine_provider, engine_model, step_mode,
      team_names, team_bluff_levels, flor_enabled,
      // Con dos o más humanos la partida espera a que todos se sienten.
      wait_for_players: (players || []).filter((p) => p.kind === "web").length >= 2,
    }),
  });
}

export function getLLMModels(provider) {
  const params = new URLSearchParams({ provider });
  return req(`/llm/models?${params}`);
}

export function getState(matchId, player, spectator = false) {
  const params = new URLSearchParams();
  if (player) params.set("player", player);
  if (spectator) params.set("spectator", "true");
  const q = params.size ? `?${params}` : "";
  return req(`/matches/${matchId}/state${q}`, {}, seatToken(matchId, player));
}

export function postStep(matchId, source = "manual") {
  return req(`/matches/${matchId}/step`, {
    method: "POST",
    body: JSON.stringify({ source }),
  });
}

export function postAction(matchId, action) {
  return req(`/matches/${matchId}/actions`, {
    method: "POST",
    body: JSON.stringify(action),
  }, seatToken(matchId, action.player));
}

export function getAdvice(matchId, player, decisionId) {
  return req(`/matches/${matchId}/advice`, {
    method: "POST",
    body: JSON.stringify({ player, decision_id: decisionId }),
  }, seatToken(matchId, player));
}

export function postSena(matchId, { de, para, sena }) {
  return req(`/matches/${matchId}/senas`, {
    method: "POST",
    body: JSON.stringify({ de, para, sena }),
  }, seatToken(matchId, de));
}

// Reserva el asiento para este dispositivo; reintentar con el token guardado
// solo confirma la reserva. 409 = el asiento es de otro dispositivo.
export async function claimSeat(matchId, player) {
  const data = await req(
    `/matches/${matchId}/seats/${encodeURIComponent(player)}/claim`,
    { method: "POST" },
    seatToken(matchId, player),
  );
  localStorage.setItem(seatTokenKey(matchId, player), data.token);
  return data.token;
}
