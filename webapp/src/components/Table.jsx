import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Hand from "./Hand.jsx";
import Actions, { actionLabel } from "./Actions.jsx";
import InviteDialog from "./InviteDialog.jsx";
import Scoreboard from "./Scoreboard.jsx";
import Spinner from "./Spinner.jsx";
import { createMatch, getAdvice, getState, postAction, postSena, postStep } from "../api.js";
import SpanishCard, { CardBack } from "./SpanishCard.jsx";
import { teamDisplayName, winnerDisplayName } from "../teamNames.js";
import { playTableSound } from "../tableAudio.js";
import { matchConfigKey, spectatorKey } from "../matchStorage.js";

// En la mesa cada vuelta de cartas se nombra "primera/segunda/tercera" (el
// reglamento la llama baza): evita confundirla con la "mano".
const VUELTAS = ["Primera", "Segunda", "Tercera"];
const vueltaLabel = (round) => VUELTAS[round - 1] || `Vuelta ${round}`;

const SENAS = ["guiño", "lengua", "ceja", "beso", "suspiro"];

const STEP_KIND_LABEL = {
  action: "elegir una acción",
  card: "jugar una carta",
  response: "responder un canto",
};

const AUTOPLAY_DELAYS = [
  { ms: 1000, label: "1s" },
  { ms: 2000, label: "2s" },
  { ms: 4000, label: "4s" },
];

// Elegir acción/responder un canto son pasos internos sin cambio visible en
// la baza. Se procesan rápido; el delay configurado se reserva para la carta,
// que es la cadencia que el espectador realmente percibe como una jugada.
const INTERNAL_AUTOPLAY_DELAY_MS = 200;
const TABLE_SOUND_KEY = "truco:table-sound";

const PROVIDER_LABELS = {
  claude: "Claude",
  codex: "Codex",
  opencode: "OpenCode",
  ollama: "Ollama",
  mock: "Mock",
};

const BLUFF_LABELS = {
  cauteloso: "Cauteloso",
  equilibrado: "Equilibrado",
  mentiroso: "Mentiroso",
};

const CALL_LABELS = {
  envido: "Envido",
  real_envido: "Real Envido",
  falta_envido: "Falta Envido",
  truco: "Truco",
  retruco: "Retruco",
  vale_cuatro: "Vale Cuatro",
  flor: "Flor",
  contraflor: "Contraflor",
  contraflor_al_resto: "Contraflor al resto",
};

const CALL_RESPONSE_LABELS = {
  quiero: "Quiero",
  no_quiero: "No quiero",
  con_flor_quiero: "Con flor quiero",
  con_flor_me_achico: "Con flor me achico",
};

const FALLBACK_REASON_LABELS = {
  "provider-timeout": "El proveedor excedió el tiempo de espera",
  "provider-unavailable": "El proveedor no estaba disponible",
  "provider-exit": "El proveedor terminó con error",
  "repair-failed": "No se pudo normalizar la respuesta del proveedor",
  "invalid-response": "El proveedor no devolvió una opción válida",
  "provider-error": "El proveedor no pudo completar la decisión",
};

const CHAT_TONES = ["teal", "violet", "gold", "coral"];

function llmIdentity(config) {
  if (!config?.provider) return null;
  const provider = PROVIDER_LABELS[config.provider] || config.provider;
  return config.model ? `${provider} · ${config.model}` : provider;
}

function preserveEngineConfig(previous, next) {
  if (!next) return next;
  const merged = next.engine_config != null || !previous?.engine_config
    ? next
    : { ...next, engine_config: previous.engine_config };
  if (!previous || merged.finished) return merged;

  // Durante el hueco entre liberar el gate y publicar el paso siguiente puede
  // llegar un poll sin manos. Si no se jugó ninguna carta, ese vacío no es un
  // estado de juego: preservamos la última mano válida para que la mesa no
  // parpadee ni parezca haber recogido las cartas.
  const transientStep = Boolean(merged.step_mode && !merged.pending_step);
  const previousPlayers = new Map(
    [...(previous.you ? [previous.you] : []), ...(previous.others || [])]
      .map((player) => [player.name, player])
  );
  const preservePlayer = (player) => {
    const before = previousPlayers.get(player?.name);
    if (!player || !before) return player;
    const nextHand = player.hand;
    const beforeHand = before.hand;
    const samePlayed = (player.played || []).length === (before.played || []).length;
    const missingTransientHand = transientStep && Array.isArray(beforeHand)
      && beforeHand.length > 0 && samePlayed
      && (!Array.isArray(nextHand) || nextHand.length === 0);
    return missingTransientHand ? { ...player, hand: beforeHand } : player;
  };

  return {
    ...merged,
    you: preservePlayer(merged.you),
    others: (merged.others || []).length === 0 && transientStep
      ? previous.others
      : (merged.others || []).map(preservePlayer),
  };
}

function latestCallAnnouncement(tableEvents, callVigente, responsePlayer) {
  const callEvents = (tableEvents || []).filter(
    (event) => event.type === "call" || event.type === "call_response"
  );
  const latest = callEvents.at(-1);
  if (callVigente) {
    const matchingCall = [...callEvents].reverse().find(
      (event) => event.type === "call" && event.call === callVigente
    );
    return {
      call: callVigente,
      player: matchingCall?.player || null,
      responder: responsePlayer,
      live: true,
    };
  }
  if (!latest) return null;
  if (latest.type === "call") {
    return {
      call: latest.call,
      player: latest.player,
      responder: null,
      live: false,
    };
  }
  return {
    call: latest.call,
    player: null,
    responder: latest.player,
    response: latest.response,
    live: false,
  };
}

function playerDomKey(name) {
  return encodeURIComponent(name);
}

const nivelTexto = (level) => level.replaceAll("_", " ");

// Resume una mano terminada a partir de sus eventos: quién se llevó la mano y
// por qué sumó cada equipo. `score.awarded` no dice su origen, así que se
// infiere del último canto o jugada que lo precede dentro de la mano.
function handSummary(events, hand) {
  const awards = [];
  let source = null;
  let trucoLevel = null;
  let folded = null;
  for (const event of events) {
    if (event.hand !== hand) continue;
    if (event.type.startsWith("envido.")) source = "envido";
    else if (event.type.startsWith("flor.")) source = "flor";
    else if (event.type === "truco.response" && event.response === "quiero") {
      trucoLevel = event.level;
      source = "truco";
    } else if (event.type === "truco.response" && event.response === "no_quiero") {
      source = `no quiso ${nivelTexto(event.level)}`;
    } else if (event.type === "fold") {
      // El motor también registra `fold` al rechazar un truco: se conserva el "no quiso".
      folded = event.player;
      if (!source?.startsWith("no quiso")) source = "mazo";
    } else if (["card.played", "round.end", "truco.start"].includes(event.type)) {
      if (source === "envido" || source === "flor" || source === null) source = "truco";
    } else if (event.type === "score.awarded") {
      const label = source === "envido" || source === "flor"
        ? source
        : source === "mazo"
          ? `${folded} se fue al mazo`
          : source?.startsWith("no quiso")
            ? source
            : trucoLevel ? nivelTexto(trucoLevel) : "la mano";
      awards.push({ team: event.team, points: event.points, label,
                    reason: event.reason || null });
    }
  }
  const end = events.find((event) => event.type === "hand.end" && event.hand === hand);
  const scores = (end?.scores || "")
    .split(",")
    .filter(Boolean)
    .map((pair) => {
      const i = pair.lastIndexOf(":");
      return { team: pair.slice(0, i), score: Number(pair.slice(i + 1)) };
    });
  const handAward = [...awards].reverse().find((a) => a.label !== "envido" && a.label !== "flor");
  return { hand, winner: handAward?.team ?? null, awards, scores };
}

function handSummaryText({ hand, winner, awards, scores }) {
  const head = winner ? `Mano ${hand}: gana ${winner}.` : `Mano ${hand} terminada.`;
  const detail = awards
    .map((a) => `${a.team} +${a.points} (${a.label})`)
    .join(" · ");
  const tally = scores.map((s) => `${s.team} ${s.score}`).join(" – ");
  return [head, detail, tally && `Van ${tally}.`].filter(Boolean).join(" ");
}

function gameEventText(event, events = []) {
  switch (event.type) {
    case "hand.start": return `Empieza la mano ${event.hand}. Mano: ${event.mano}.`;
    case "hand.end": return handSummaryText(handSummary(events, event.hand));
    case "card.played": return event.card?.tapada
      ? `${event.player} tiró una carta boca abajo.`
      : `${event.player} tiró el ${event.card?.numero} de ${event.card?.palo}.`;
    case "round.end": return event.winner
      ? `${vueltaLabel(event.round)}: gana ${event.winner}.`
      : `${vueltaLabel(event.round)}: parda.`;
    case "score.awarded": return `${event.team} suma ${event.points} ${event.points === 1 ? "punto" : "puntos"} (${event.after}).${event.reason ? ` ${event.reason}` : ""}`;
    case "envido.start":
    case "truco.start": return `${event.caller} cantó ${event.level.replaceAll("_", " ")}.`;
    case "envido.response":
    case "truco.response": return `${event.responder} respondió ${event.response.replaceAll("_", " ")}.`;
    case "flor.start": return `${event.singer} cantó flor.`;
    case "flor.response": return `${event.defender} respondió ${event.response.replaceAll("_", " ")}.`;
    case "fold": return `${event.player} se fue al mazo.`;
    case "match.end": return `Terminó el chico. Ganó ${event.winner}.`;
    default: return null;
  }
}

function emptyTableMessage(state) {
  const events = state.game_events || [];
  const currentHand = [...events].reverse().find((event) => event.type === "hand.start")?.hand;
  const handEvents = events.filter((event) => event.hand === currentHand);
  const lastAward = [...handEvents].reverse().find((event) => event.type === "score.awarded");
  const envido = handEvents.some((event) => event.type === "envido.start");
  if (lastAward && envido) {
    return `${lastAward.team} sumó ${lastAward.points} por envido. Todavía no se tiraron cartas.`;
  }
  return "Todavía no se tiraron cartas en esta mano.";
}

export default function Table({ state: propState, matchId, seat }) {
  const [state, setState] = useState(propState);
  const [busy, setBusy] = useState(false);
  const [tapada, setTapada] = useState(false);
  const [senaAbierta, setSenaAbierta] = useState(false);
  const [toast, setToast] = useState(null);
  const [handResult, setHandResult] = useState(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [advice, setAdvice] = useState(null);
  const [autoPlay, setAutoPlay] = useState(() => seat == null);
  const [autoDelay, setAutoDelay] = useState(2000);
  const [stepping, setStepping] = useState(false);
  const [stepSource, setStepSource] = useState(null);
  const [dealPhase, setDealPhase] = useState(
    () => propState?.finished || !propState?.mano ? null : "shuffle"
  );
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem(TABLE_SOUND_KEY) === "1"
  );
  const historialRef = useRef(null);
  const stepModeSeenRef = useRef(Boolean(propState?.step_mode || propState?.pending_step));
  const dealtHandRef = useRef(null);
  const dealTimerRef = useRef(null);
  const finishDealTimerRef = useRef(null);
  const steppingRef = useRef(false);

  useEffect(() => {
    setState((current) => preserveEngineConfig(current, propState));
  }, [propState]);

  useEffect(() => {
    const clearDealTimers = () => {
      clearTimeout(dealTimerRef.current);
      clearTimeout(finishDealTimerRef.current);
      dealTimerRef.current = null;
      finishDealTimerRef.current = null;
    };

    if (state.finished || !state.mano) {
      clearDealTimers();
      setDealPhase(null);
      return;
    }

    const players = [
      ...(state.you ? [state.you] : []),
      ...(state.others || []),
    ];
    const playedCount = players.reduce(
      (total, player) => total + (player.played || []).length,
      0
    );
    const previousHand = dealtHandRef.current;
    const newHand = !previousHand
      || previousHand.mano !== state.mano
      || playedCount < previousHand.playedCount;
    dealtHandRef.current = { mano: state.mano, playedCount };
    if (!newHand) return;

    clearDealTimers();
    setDealPhase("shuffle");
    dealTimerRef.current = setTimeout(() => setDealPhase("deal"), 480);
    finishDealTimerRef.current = setTimeout(() => setDealPhase(null), 1250);
  }, [state.finished, state.mano, state.you, state.others]);

  useEffect(() => () => {
    clearTimeout(dealTimerRef.current);
    clearTimeout(finishDealTimerRef.current);
  }, []);

  useEffect(() => {
    localStorage.setItem(TABLE_SOUND_KEY, soundEnabled ? "1" : "0");
    if (soundEnabled && dealPhase) {
      playTableSound(dealPhase);
    }
  }, [dealPhase, soundEnabled]);

  useEffect(() => {
    if (historialRef.current) historialRef.current.scrollTop = historialRef.current.scrollHeight;
  }, [state.game_events?.length]);

  // Cartel con el resultado de cada mano recién terminada. La primera carga
  // solo marca lo ya visto: abrir una partida en curso no repite el cartel.
  const lastHandEndRef = useRef(undefined);
  useEffect(() => {
    const events = state.game_events || [];
    const lastEnd = [...events].reverse().find((event) => event.type === "hand.end");
    const seen = lastHandEndRef.current;
    lastHandEndRef.current = lastEnd?.id ?? null;
    if (seen === undefined || !lastEnd || lastEnd.id === seen) return undefined;
    setHandResult(handSummary(events, lastEnd.hand));
    const t = setTimeout(() => setHandResult(null), 6000);
    return () => clearTimeout(t);
  }, [state.game_events]);

  const pendingStep = state.pending_step;
  if (state.step_mode || pendingStep) stepModeSeenRef.current = true;
  const spectatorStepMode = stepModeSeenRef.current;
  const stepGeneration = state.step_generation ??
    `${pendingStep?.player || "none"}:${pendingStep?.kind || "none"}`;

  async function step(source = "manual") {
    if (steppingRef.current) return;
    steppingRef.current = true;
    setStepping(true);
    setStepSource(source);
    try {
      const next = await postStep(matchId, source);
      setState((current) => preserveEngineConfig(current, next));
    } catch (error) {
      setActionError(
        `No se pudo avanzar la jugada: ${error?.message || "error de conexión"}`
      );
      if (source === "autoplay") setAutoPlay(false);
    } finally {
      steppingRef.current = false;
      setStepping(false);
      setStepSource(null);
    }
  }

  // Auto-play (docs/step-mode.md): re-programa el próximo step con el
  // delay elegido, en vez de un setInterval fijo — así respeta el tiempo
  // real que tarda cada agente en decidir (puede variar mucho entre
  // proveedores) en lugar de superponer pedidos.
  useEffect(() => {
    if (!autoPlay || stepping || !pendingStep || state.finished) return;
    const delay = pendingStep.kind === "card"
      ? autoDelay
      : INTERNAL_AUTOPLAY_DELAY_MS;
    const t = setTimeout(() => { step("autoplay"); }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, autoDelay, stepGeneration, state.finished, stepping]);

  // Entrega de señas (reglas-v2.md §4): mostrar y auto-ocultar
  useEffect(() => {
    const s = propState?.you?.sena_recibida;
    if (s) {
      setToast(`${s.de} te hizo: ${s.sena}`);
      const t = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(t);
    }
  }, [propState?.you?.sena_recibida]);

  useEffect(() => {
    if (!actionError) return;
    const t = setTimeout(() => setActionError(null), 4000);
    return () => clearTimeout(t);
  }, [actionError]);

  const you = state.you;
  const myTurn = Boolean(
    you?.pending && state.turn === seat && !state.finished
  );
  const adviceDecisionId = myTurn ? you.pending.id : null;

  useEffect(() => {
    if (!adviceDecisionId || !seat) {
      setAdvice(null);
      return undefined;
    }
    let active = true;
    setAdvice({ id: adviceDecisionId, loading: true });
    getAdvice(matchId, seat, adviceDecisionId)
      .then((result) => {
        if (active && result.decision_id === adviceDecisionId) {
          setAdvice({ id: adviceDecisionId, ...result });
        }
      })
      .catch((error) => {
        if (active) setAdvice({ id: adviceDecisionId,
                                unconfigured: error.status === 422,
                                unavailable: error.status !== 409 });
      });
    return () => { active = false; };
  }, [matchId, seat, adviceDecisionId]);

  const others = state.others || [];
  const partner =
    you && others.find((o) => o.team === you.team);
  const rivals = others.filter((o) => !you || o.team !== you.team);
  // Asientos humanos de la mesa: con más de uno tiene sentido invitar.
  const humanSeats = [...(you ? [you] : []), ...others]
    .filter((player) => !player.agent)
    .map((player) => player.name);
  // Presencia de los otros humanos: "ausente" hasta que reservan su asiento.
  const presenceProps = (player) => {
    if (player.agent || humanSeats.length < 2 || state.finished) return {};
    const present = (state.claimed_seats || []).includes(player.name);
    return { presence: present ? "presente" : "ausente", onInvite: () => setInviteOpen(true) };
  };

  async function send(payload) {
    if (busy) return;
    setBusy(true);
    try {
      await postAction(matchId, { player: seat, ...payload });
      const next = await getState(matchId, seat);
      setState((current) => preserveEngineConfig(current, next));
    } catch (e) {
      // Un 409 suele indicar que el poll mostró por un instante una decisión
      // que acaba de cambiar. Releer el estado evita mostrar un error de cola
      // al jugador cuando la mesa ya avanzó.
      if (e.status === 409) {
        try {
          const next = await getState(matchId, seat);
          setState((current) => preserveEngineConfig(current, next));
        } catch {
          // El polling regular reintentará.
        }
      } else if (e.status) {
        setActionError(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  // Responder un canto no admite tirar carta: el motor lo rechazaría (422).
  const canPlayCard = myTurn && you?.pending?.decision !== "response";

  function playCard(card) {
    if (!canPlayCard || busy) return;
    send({ action: "play_card", card, tapada });
    setTapada(false); // la jugada boca abajo es por única vez
  }

  async function mandarSena(sena) {
    setSenaAbierta(false);
    try {
      await postSena(matchId, { de: seat, para: partner.name, sena });
    } catch {
      /* sin destino válido: ignorar */
    }
  }

  async function revancha() {
    let cfg = null;
    try {
      cfg = JSON.parse(localStorage.getItem("truco:lastConfig") || "null");
    } catch {
      /* sin config previa */
    }
    if (!cfg) {
      // Spectators and guests may not have the creator's local config. Keep
      // the action useful by taking them to the lobby instead of silently
      // swallowing the click.
      window.location.href = "/";
      return;
    }
    try {
      const data = await createMatch({
        mode: cfg.mode,
        target_score: cfg.target_score,
        players: cfg.players.map((player) => ({
          name: player.name,
          kind: player.kind,
          ...(player.kind === "agent"
            ? {
                provider: player.provider,
                model: player.model || undefined,
                ...(cfg.bluff_scope !== "team"
                  ? { bluff_level: player.bluffLevel || player.bluff_level }
                  : {}),
              }
            : {}),
        })),
        engine: cfg.engine,
        engine_provider: cfg.engine_provider,
        engine_model: cfg.engine_model || undefined,
        team_bluff_levels: cfg.bluff_scope === "team"
          ? cfg.team_bluff_levels
          : undefined,
        flor_enabled: cfg.flor_enabled,
        step_mode: cfg.players.every((player) => player.kind === "agent"),
      });
      // Una revancha debe conservar el contexto que hacía usable la partida
      // original. En particular, dos agentes vuelven a abrirse como espectador
      // y la vista puede recuperar proveedor/modelo sin depender del match viejo.
      localStorage.setItem("truco:lastConfig", JSON.stringify(cfg));
      localStorage.setItem(matchConfigKey(data.match_id), JSON.stringify(cfg));
      if (cfg.players.every((player) => player.kind === "agent")) {
        localStorage.setItem(spectatorKey(data.match_id), "1");
      }
      window.location.href = `/mesa?match=${data.match_id}`;
    } catch (error) {
      setActionError(
        `No se pudo iniciar la revancha: ${error?.message || "error de conexión"}`
      );
    }
  }

  return (
    <main
      className={`mesa mesa-bg game-screen flex min-h-screen flex-col ${you ? "player-game-layout" : ""} ${handResult ? "player-game-layout--result" : ""}`}
      data-testid="mesa"
    >
      {!state.finished && you && state.turn && (
        <div className="game-shell game-turn-slot" data-testid="turn-status-slot">
          <div
            className={
              "turn-banner game-turn-banner glass-panel flex items-center gap-2 rounded-full " +
              "px-5 py-2 font-serif-display text-sm font-bold shadow-lg shadow-black/30 " +
              (myTurn
                ? "border-teal/50! text-teal animate-pulso"
                : state.turn
                  ? "text-crema"
                  : "turn-banner--resolving border-crema/10! text-crema/55")
            }
            data-testid="turn-banner"
          >
            {state.turn ? (
              <span
                className={
                  "inline-block h-2.5 w-2.5 rounded-full " +
                  (myTurn
                    ? "bg-teal shadow-[0_0_8px_var(--color-teal)]"
                    : "bg-oro animate-pulse")
                }
              />
            ) : (
              <Spinner testId="turn-wait-spinner" />
            )}
            {myTurn
              ? "¡Tu turno! Jugá una carta o cantá algo."
              : state.turn ? `Turno de ${state.turn}` : "Preparando siguiente jugada…"}
          </div>
        </div>
      )}

      {inviteOpen && (
        <InviteDialog
          matchId={matchId}
          seats={humanSeats}
          claimedSeats={state.claimed_seats}
          onClose={() => setInviteOpen(false)}
        />
      )}

      {handResult && (
        <div
          className="hand-result glass-panel animate-jugar"
          role="status"
          aria-live="polite"
          data-testid="resultado-mano"
        >
          <p className="hand-result__title">
            {handResult.winner
              ? `Mano ${handResult.hand}: gana ${handResult.winner}`
              : `Mano ${handResult.hand} terminada`}
          </p>
          <div className="hand-result__detail">
            {handResult.awards.map((a, i) => (
              <span key={i}>
                <strong>{a.team}</strong> +{a.points} {a.points === 1 ? "punto" : "puntos"} · {a.label}
                {a.reason && <small className="hand-result__reason">{a.reason}</small>}
              </span>
            ))}
          </div>
          {handResult.scores.length > 0 && (
            <p className="hand-result__score">
              Van {handResult.scores.map((s) => `${s.team} ${s.score}`).join(" – ")}
            </p>
          )}
          <button type="button" className="hand-result__close" aria-label="Cerrar resultado de mano"
                  onClick={() => setHandResult(null)}>×</button>
        </div>
      )}

      {!you ? (
        <SpectatorArena
          players={others}
          mano={state.mano}
          turn={state.turn}
          pendingStep={pendingStep}
          callVigente={state.call_vigente}
          tableEvents={state.table_events}
          eventsSupported={Array.isArray(state.table_events)}
          stepMode={spectatorStepMode}
          finished={state.finished}
          engineConfig={state.engine_config}
          autoPlay={autoPlay}
          setAutoPlay={setAutoPlay}
          autoDelay={autoDelay}
          setAutoDelay={setAutoDelay}
          stepping={stepping}
          stepSource={stepSource}
          recovering={Boolean(state.recovering)}
          lastAgentDecision={state.last_agent_decision}
          dealPhase={dealPhase}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((enabled) => !enabled)}
          onStep={step}
          scoreboard={(
            <Scoreboard
              teams={state.teams}
              target={state.target_score}
              winner={state.winner}
              finished={state.finished}
            />
          )}
        />
      ) : (
        <div
          className={`paño game-shell game-player-stage ${others.length === 1 ? "game-player-stage--duel" : ""} relative flex flex-1 flex-col overflow-hidden items-center justify-center gap-4 py-2`}
        >
        <div className="player-table-scoreboard" data-testid="table-scoreboard">
          <Scoreboard
            teams={state.teams}
            target={state.target_score}
            winner={state.winner}
            finished={state.finished}
          />
        </div>
        {dealPhase && (
          <DealSequence phase={dealPhase} playerCount={others.length + 1} />
        )}
        {/* compañero enfrente en 2v2 */}
        {partner && (
          <PlayerSlot
            player={partner}
            isMano={state.mano === partner.name}
            isTurn={state.turn === partner.name}
            side="top"
            dataTestid={`slot-${partner.name}`}
            {...presenceProps(partner)}
            onSena={() => setSenaAbierta((v) => !v)}
            senaAbierta={senaAbierta}
            senas={SENAS}
            onElegirSena={mandarSena}
          />
        )}

        <div className="fila-media flex w-full items-center justify-center gap-4">
          {rivals[0] && (
            <PlayerSlot
              player={rivals[0]}
              isMano={state.mano === rivals[0].name}
              isTurn={state.turn === rivals[0].name}
              side="left"
              dataTestid={`slot-${rivals[0].name}`}
              {...presenceProps(rivals[0])}
            />
          )}

          <div
            className="centro flex flex-1 items-center justify-center"
            data-testid="centro"
          >
            <div
              className="bazas glass-panel flex min-w-[280px] flex-col gap-3
                         rounded-xl px-4 py-4"
            >
              <span className="baza-titulo text-center text-[0.62rem] font-bold
                                uppercase tracking-widest text-crema/40">
                Cartas en la mesa
              </span>
              <div className="grid grid-cols-2 gap-2" data-testid="player-trick">
                {[...rivals, ...(partner ? [partner] : []), you].map((player) => (
                  <PlayedCardsSpot key={player.name} player={player} cards={player.played || []} />
                ))}
              </div>
              {[you, ...others].every((player) => (player.played || []).length === 0) && (
                <p className="text-center text-xs text-crema/60" data-testid="empty-table-explanation">
                  {emptyTableMessage(state)}
                </p>
              )}
            </div>
          </div>

          {rivals[1] && (
            <PlayerSlot
              player={rivals[1]}
              isMano={state.mano === rivals[1].name}
              isTurn={state.turn === rivals[1].name}
              side="right"
              dataTestid={`slot-${rivals[1].name}`}
              {...presenceProps(rivals[1])}
            />
          )}
        </div>

        </div>
      )}

      <div className="pie flex justify-center px-4 pb-6 pt-2">
        {you && (
          <div
            className={
              "mi-zona relative flex flex-col items-center gap-2 " +
              (state.mano === seat ? "player-own-zone--mano" : "")
            }
            data-testid="mi-zona"
          >
            <div className="quien text-base text-crema">
              <PlayerKindIcon player={you} />
              <strong>{seat}</strong>
              {state.mano === seat && <span className="chip inline-block ml-1.5 rounded-full bg-oro/20 border border-oro/50 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wide text-oro">MANO</span>}
              {myTurn && <span className="chip turno inline-block ml-1.5 rounded-full bg-teal/20 border border-teal/50 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wide text-teal animate-pulso">TU TURNO</span>}
              {humanSeats.length > 1 && (
                <button
                  type="button"
                  data-testid="abrir-invitacion"
                  onClick={() => setInviteOpen(true)}
                  className="ml-2 inline-flex items-center gap-1 rounded-full border border-oro/50
                             bg-oro/15 px-2.5 py-0.5 text-[0.7rem] font-bold text-oro hover:bg-oro/25"
                >
                  ✉ Invitar
                </button>
              )}
            </div>
            <AgentIdentity player={you} />
            {state.waiting_for?.length > 0 ? (
              <section
                className="glass-panel flex w-full max-w-xl flex-col items-center gap-2 rounded-2xl
                           border-oro/50! px-5 py-4 text-center"
                data-testid="esperando-jugadores"
                role="status"
              >
                <h3 className="font-serif-display text-lg font-bold text-crema">
                  La partida empieza cuando se sume {state.waiting_for.join(" y ")}
                </h3>
                <p className="text-xs text-crema/60">
                  Todavía no se repartieron cartas. Invitá desde el panel de {state.waiting_for.join(" y ")}.
                </p>
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="rounded-full bg-oro px-4 py-1.5 text-sm font-bold text-tinta hover:brightness-110"
                >
                  ✉ Invitar con QR o link
                </button>
              </section>
            ) : you.pending ? (
              <section
                className="decision-panel glass-panel flex w-full max-w-xl flex-col items-center
                           gap-3 rounded-2xl px-5 py-4 text-center"
                data-testid="panel-decision"
                aria-labelledby="decision-titulo"
              >
                <div className="flex flex-col items-center gap-0.5">
                  <h3 id="decision-titulo" className="decision-panel__titulo font-serif-display text-lg font-bold text-crema" data-testid="banner-canto">
                    {decisionPrompt(you.pending).title}
                  </h3>
                  <p className="text-xs text-crema/60">{decisionPrompt(you.pending).hint}</p>
                </div>
                <Actions
                  pending={you.pending}
                  onAction={(p) => send(p)}
                  suggested={!advice?.loading && advice?.id === adviceDecisionId ? advice?.choice : null}
                />
              </section>
            ) : myTurn ? (
              <p className="text-crema">Es tu turno: jugá una carta.</p>
            ) : (
              !state.finished && (
                <div className="flex flex-col items-center gap-1.5">
                  {state.call_vigente && (
                    <p
                      className="banner-canto glass-panel flex items-center gap-2 rounded-full
                                 border-violeta/40! px-4 py-1.5 text-sm text-violeta
                                 shadow-[0_0_20px_rgba(168,85,247,0.18)]"
                      data-testid="banner-canto"
                    >
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-violeta animate-pulso-violeta" />
                      {bannerTexto(state, seat)}
                    </p>
                  )}
                  <p className="flex items-center gap-2 text-sm italic text-crema/70" data-testid="esperando" role="status">
                    <Spinner testId="player-wait-spinner" />
                    Esperando a {state.turn || "que se resuelva la jugada"}…
                  </p>
                </div>
              )
            )}
            {myTurn && !busy && adviceDecisionId && advice?.id === adviceDecisionId
              && advice.unavailable && !advice.unconfigured && (
              <small className="text-xs text-crema/50" data-testid="llm-advice-error">
                El asesor no pudo responder. Podés jugar normalmente.
              </small>
            )}
            {/* El globo de pensamiento solo aparece si hay algo que pensar: sin
                asesor configurado no ocupa la mesa. */}
            {myTurn && !busy && adviceDecisionId && advice?.id === adviceDecisionId
              && (advice.loading || advice.choice) && (
              <div className="llm-advice" data-testid="llm-advice" role="status" aria-live="polite">
                <span className="llm-advice__spark" aria-hidden="true">💡</span>
                {advice.loading ? (
                  <><Spinner testId="advice-spinner" /> El asesor está pensando…</>
                ) : advice.choice ? (
                  <>
                    <span className="llm-advice__label">Sugerencia de {advice.provider}</span>
                    <strong>{advice.card
                      ? `${advice.card.numero} de ${advice.card.palo}`
                      : advice.choice === "jugar" ? "Jugar una carta" : actionLabel(advice.choice)}</strong>
                    <small>Según tu mano, el marcador y las jugadas visibles. Vos decidís.</small>
                  </>
                ) : null}
              </div>
            )}
            <Hand cards={you.hand} myTurn={canPlayCard} onPlay={playCard} />
            {canPlayCard && (
              <label
                className="toggle-tapada inline-flex cursor-pointer items-center
                           gap-1.5 text-xs text-crema/70"
                data-testid="toggle-tapada"
              >
                <input
                  type="checkbox"
                  checked={tapada}
                  onChange={(e) => setTapada(e.target.checked)}
                />
                Tirar la carta boca abajo
              </label>
            )}
          </div>
        )}
      </div>

      {you && (
        <aside className="player-activity glass-panel" aria-label="Actividad de la partida">
          <h2 className="player-activity__title">Actividad de la partida</h2>
          {!state.finished && !myTurn && (
            <p className="player-activity__status" role="status" data-testid="player-activity-status">
              <Spinner testId="activity-spinner" />
              {state.recovering
                ? "Recuperando la partida…"
                : state.waiting_for?.length
                  ? `Esperando a ${state.waiting_for.join(" y ")}…`
                  : state.turn
                  ? `${state.turn} está decidiendo…`
                  : "Resolviendo la jugada…"}
            </p>
          )}
          <div ref={historialRef} className="player-activity__log" role="log" aria-live="polite" data-testid="historial">
            {(state.game_events || []).length === 0 ? (
              <p className="text-crema/50">Las jugadas aparecerán acá.</p>
            ) : (
              state.game_events.map((event) => (
                <p key={event.id} className="player-activity__entry">
                  <span className="player-activity__hand">M{event.hand}</span>
                  <span className="player-activity__content">
                    <span>{gameEventText(event, state.game_events)}</span>
                    {event.type === "card.played" && event.card && (
                      event.card.tapada ? (
                        <CardBack className="spanish-card-back--played" testid={`history-card-${event.id}`} />
                      ) : (
                        <SpanishCard card={event.card} size="played" testid={`history-card-${event.id}`} />
                      )
                    )}
                  </span>
                </p>
              ))
            )}
          </div>
          <details className="player-activity__hints">
            <summary>Consejos para jugar</summary>
            <p>Para jugar con otra persona desde su celular, tocá <strong>Invitar</strong> junto a tu nombre y que escanee el QR.</p>
          </details>
        </aside>
      )}

      {toast && (
        <div
          className="toast-sena glass-panel animate-jugar fixed bottom-38 left-1/2 z-40
                     -translate-x-1/2 rounded-full border-teal/40! px-5 py-2 font-bold
                     text-teal shadow-xl shadow-black/45"
          data-testid="toast-sena"
        >
          {toast}
        </div>
      )}

      {actionError && (
        <div
          className="toast-error animate-jugar fixed bottom-52 left-1/2 z-40
                     -translate-x-1/2 rounded-full bg-red-700 px-5 py-2 font-bold
                     text-white shadow-xl shadow-black/45"
          data-testid="toast-error"
        >
          {actionError}
        </div>
      )}

      {state.finished && (
        <div
          className="overlay fixed inset-0 z-50 flex items-center justify-center
                     bg-base-deep/88 px-5 py-8 text-crema backdrop-blur-sm"
          data-testid="fin-partida"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fin-partida-title"
        >
          <div className="relative z-10 flex w-full max-w-md flex-col items-center gap-4
                          rounded-2xl border border-crema/15 bg-base/95 px-6 py-7
                          text-center shadow-2xl shadow-black/60">
            <h2 id="fin-partida-title" className="text-2xl font-bold">
              {state.error
                ? "Partida interrumpida"
                : `🏆 Ganó ${winnerDisplayName(state.teams, state.winner)}`}
            </h2>
            {state.error && (
              <p className="max-w-md text-sm text-crema/75">
                {state.error}
              </p>
            )}
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={revancha}
                className="min-h-11 flex-1 rounded-full border border-teal/70
                           bg-teal/20 px-8 py-2.5 font-bold text-teal
                           shadow-[0_0_24px_rgba(46,230,196,0.2)] transition
                           hover:bg-teal/35 hover:shadow-[0_0_30px_rgba(46,230,196,0.32)]
                           focus-visible:outline-2 focus-visible:outline-offset-2
                           focus-visible:outline-teal"
              >
                Revancha
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/";
                }}
                className="min-h-11 flex-1 rounded-full border border-crema/55
                           bg-crema/10 px-8 py-2.5 font-bold text-crema transition
                           hover:bg-crema/20 focus-visible:outline-2
                           focus-visible:outline-offset-2 focus-visible:outline-crema"
              >
                Lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

// Pregunta y ayuda del panel de decisión, según lo que el motor espera.
function decisionPrompt(pending) {
  const options = pending.options || [];
  const canCall = options.filter((o) => !["jugar", "irse_al_mazo"].includes(o));
  switch (pending.decision) {
    case "offer":
      return options.includes("envido")
        ? { title: "¿Querés cantar envido?", hint: "Cantá, pasá, o tirá una carta para seguir sin envido." }
        : { title: "¿Cantás flor?", hint: "Si tenés flor, este es el momento de cantarla." };
    case "response":
      return {
        title: `Te cantaron ${pending.call === "flor" ? "¡Flor!" : CALL_LABELS[pending.call] || actionLabel(pending.call)}`,
        hint: "Elegí tu respuesta.",
      };
    case "card":
      return { title: "Tirá una carta", hint: "Tocá la carta que querés jugar." };
    default:
      return {
        title: "Tirá una carta",
        hint: canCall.length
          ? `Tocá una carta, o cantá ${canCall.map(actionLabel).join(" / ")} antes de tirar.`
          : "Tocá la carta que querés jugar.",
      };
  }
}

function bannerTexto(state, seat) {
  const call = state.call_vigente;
  const esMiTurno = state.turn === seat;
  const base = call === "flor" ? "¡Flor!" : CALL_LABELS[call] || call;
  const texto = call === "envido" || call === "truco" ? `${base} cantado` : base;
  return esMiTurno
    ? `${texto} — te toca decidir`
    : `${texto}: esperando a ${state.turn}`;
}

function SpectatorArena({
  players,
  mano,
  turn,
  pendingStep,
  callVigente,
  tableEvents,
  eventsSupported,
  stepMode,
  finished,
  engineConfig,
  autoPlay,
  setAutoPlay,
  autoDelay,
  setAutoDelay,
  stepping,
  stepSource,
  recovering,
  lastAgentDecision,
  dealPhase,
  soundEnabled,
  onToggleSound,
  onStep,
  scoreboard,
}) {
  const feltRef = useRef(null);
  const playedCountsRef = useRef(null);
  const flightTimerRef = useRef(null);
  const flightIdRef = useRef(0);
  const [cardFlight, setCardFlight] = useState(null);
  const teamNames = [...new Set(players.map((player) => player.team))];
  const teams = teamNames.map((name) => ({
    name,
    players: players.filter((player) => player.team === name),
  }));
  const showStepStatus = !autoPlay && !stepping && Boolean(pendingStep);
  const responsePlayer = pendingStep?.kind === "response" ? pendingStep.player : null;
  const activeCall = latestCallAnnouncement(tableEvents, callVigente, responsePlayer);

  useLayoutEffect(() => {
    const nextCounts = new Map(
      players.map((player) => [player.name, (player.played || []).length])
    );
    const previousCounts = playedCountsRef.current;
    if (!previousCounts) {
      playedCountsRef.current = nextCounts;
      return;
    }
    // Si una carta llega mientras todavía se representa el reparto, se deja
    // pendiente para animarla apenas se despeja el paño en vez de perderla.
    if (dealPhase) return;
    playedCountsRef.current = nextCounts;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const player = players.find(
      (candidate) => (candidate.played || []).length > (previousCounts.get(candidate.name) || 0)
    );
    if (!player) return;
    const card = (player.played || []).at(-1);
    const felt = feltRef.current;
    const key = playerDomKey(player.name);
    const source = felt?.querySelector(`[data-flight-hand="${key}"]`);
    const target = felt?.querySelector(`[data-flight-target="${key}"]`);
    if (!card || !felt || !source || !target) return;

    const feltRect = felt.getBoundingClientRect();
    const sourceRect = source.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const cardWidth = 60;
    const cardHeight = 92;
    const from = {
      x: sourceRect.left - feltRect.left + sourceRect.width / 2 - cardWidth / 2,
      y: sourceRect.top - feltRect.top + sourceRect.height / 2 - cardHeight / 2,
    };
    const to = {
      x: targetRect.left - feltRect.left + targetRect.width / 2 - cardWidth / 2,
      y: targetRect.top - feltRect.top + targetRect.height / 2 - cardHeight / 2,
    };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    flightIdRef.current += 1;
    setCardFlight({
      id: flightIdRef.current,
      playerName: player.name,
      card,
      from,
      dx,
      dy,
      midX: dx * 0.58,
      midY: dy * 0.58 - Math.min(74, 28 + Math.abs(dy) * 0.12),
    });

    clearTimeout(flightTimerRef.current);
    flightTimerRef.current = setTimeout(() => {
      setCardFlight(null);
      if (soundEnabled) playTableSound("card");
    }, 620);
  }, [dealPhase, players, soundEnabled]);

  useEffect(() => () => {
    clearTimeout(flightTimerRef.current);
  }, []);

  return (
    <section
      className="spectator-arena game-shell flex flex-1 flex-col gap-4 pb-6 pt-3"
      data-testid="spectator-arena"
      aria-label="Mesa de agentes en vivo"
    >
      <div className="spectator-heading flex items-center justify-between gap-3 px-1">
        <div>
          <p className="text-[0.62rem] font-bold uppercase tracking-[0.24em] text-teal/70">
            Mesa de agentes
          </p>
          <h2 className="font-serif-display text-lg text-crema">Vista en vivo</h2>
          {engineConfig?.kind === "llm" && llmIdentity(engineConfig) && (
            <p
              className="mt-0.5 text-[0.62rem] font-semibold text-crema/55"
              data-testid="engine-llm-identity"
            >
              Motor de reglas · {llmIdentity(engineConfig)}
            </p>
          )}
          {!eventsSupported && stepMode && (
            <p
              className="mt-1 inline-flex rounded-full border border-oro/35 bg-oro/10 px-2 py-0.5
                         text-[0.58rem] font-semibold text-oro"
              data-testid="legacy-events-warning"
              role="status"
            >
              Servidor sin registro de cantos · reiniciá el backend
            </p>
          )}
        </div>
        <div className="spectator-tools flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className="sound-toggle inline-flex min-h-9 items-center gap-1.5 rounded-full border
                       border-crema/15 bg-black/15 px-3 text-xs font-semibold text-crema/70
                       transition hover:border-teal/40 hover:text-teal focus-visible:outline-2
                       focus-visible:outline-offset-2 focus-visible:outline-teal"
            data-testid="table-sound-toggle"
            aria-pressed={soundEnabled}
            aria-label={`${soundEnabled ? "Desactivar" : "Activar"} sonidos de la mesa`}
            onClick={onToggleSound}
          >
            <span aria-hidden="true">{soundEnabled ? "🔊" : "🔇"}</span>
            Sonido
          </button>
          <span
            className={
              "rounded-full border px-3 py-1 text-xs font-semibold " +
              (autoPlay
                ? "border-teal/35 bg-teal/10 text-teal"
                : "border-oro/35 bg-oro/10 text-oro")
            }
            data-testid="spectator-status"
          >
            {autoPlay
              ? `Automático · ${autoDelay / 1000}s entre cartas`
              : "Pausado · avance manual"}
          </span>
          {lastAgentDecision?.source === "fallback" && (
            <span
              className="rounded-full border border-oro/40 bg-oro/10 px-3 py-1 text-xs font-semibold text-oro"
              data-testid="agent-fallback-status"
              title={FALLBACK_REASON_LABELS[lastAgentDecision.reason]
                || "El proveedor no devolvió una opción válida"}
            >
              Fallback legal · {lastAgentDecision.player}
            </span>
          )}
        </div>
      </div>

      <div
        className="spectator-felt relative flex flex-1 flex-col justify-between overflow-hidden
                   rounded-[2.75rem] border border-teal/25 px-4 py-4
                   shadow-[inset_0_0_90px_rgba(0,0,0,0.62),0_24px_65px_rgba(0,0,0,0.38)]
                   sm:px-7 sm:py-5"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(40,112,81,.62) 0%, rgba(18,69,50,.82) 48%, rgba(7,35,26,.98) 100%)",
        }}
        data-testid="spectator-felt"
        aria-label="Paño de la mesa de truco"
        ref={feltRef}
      >
        <div className="pointer-events-none absolute inset-2 rounded-[2.25rem] border border-crema/10" />

        {dealPhase && (
          <DealSequence phase={dealPhase} playerCount={players.length} />
        )}

        {cardFlight && <CardFlight flight={cardFlight} />}

        <div className="spectator-table-head">
          <div className="table-scoreboard" data-testid="table-scoreboard">
            {scoreboard}
          </div>
          {teams[0] && (
            <SpectatorTeam
              team={teams[0]}
              mano={mano}
              turn={turn}
              side="top"
            />
          )}
          <span className="spectator-table-head__balance" aria-hidden="true" />
        </div>

        <div className="spectator-middle" data-testid="spectator-middle">
          <SpectatorTrick
            players={players}
            receivingPlayer={cardFlight?.playerName || null}
            waitStatus={
              recovering
                ? "Recuperando la mano…"
                : stepping
                  ? stepSource === "autoplay"
                    ? "Resolviendo jugada automática…"
                    : "Resolviendo jugada manual…"
                  : stepMode && !pendingStep && !finished
                    ? "Preparando jugada…"
                    : null
            }
          />
          <TableCallChat
            players={players}
            events={tableEvents}
            current={activeCall}
          />
        </div>

        {teams[1] && (
          <SpectatorTeam
            team={teams[1]}
            mano={mano}
            turn={turn}
            side="bottom"
          />
        )}
      </div>

      {stepMode && !finished && (
        <div
          className={
            "step-controls glass-panel rounded-2xl border-teal/25! shadow-lg shadow-black/25 " +
            (showStepStatus
              ? "flex flex-col items-stretch justify-between gap-3 px-4 py-3 " +
                "sm:flex-row sm:items-center"
              : "step-controls--collapsed flex flex-row items-center justify-center px-2 py-2")
          }
          data-testid="step-controls"
          data-collapsed={showStepStatus ? "false" : "true"}
        >
          {showStepStatus && (
            <p className="step-controls__status text-sm text-crema/75">
              Próxima movida
              <span className="mx-2 text-crema/25">/</span>
              <strong className="text-crema">{pendingStep.player}</strong>{" "}
              <span>{STEP_KIND_LABEL[pendingStep.kind] || pendingStep.kind}</span>
            </p>
          )}
          <div className="step-controls__actions flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="siguiente-movida"
              disabled={stepping || !pendingStep}
              aria-busy={stepping}
              onClick={() => {
                setAutoPlay(false);
                onStep("manual");
              }}
              className="step-controls__next min-h-11 rounded-full border border-teal/50 bg-teal/20 px-5
                         text-sm font-bold text-teal shadow-[0_0_16px_rgba(46,230,196,0.18)]
                         transition hover:bg-teal/30 focus-visible:outline-2
                         focus-visible:outline-offset-2 focus-visible:outline-teal
                         disabled:cursor-not-allowed disabled:opacity-60"
            >
              Siguiente movida
            </button>
            <label className="flex min-h-11 items-center gap-2 rounded-full border
                              border-crema/15 px-3 text-xs text-crema">
              <input
                type="checkbox"
                data-testid="auto-play"
                checked={autoPlay}
                onChange={(event) => setAutoPlay(event.target.checked)}
              />
              Automático
            </label>
            <select
              data-testid="auto-play-delay"
              aria-label="Delay entre cartas"
              value={autoDelay}
              disabled={!autoPlay}
              onChange={(event) => setAutoDelay(Number(event.target.value))}
              className="min-h-11 rounded-full border border-crema/20 bg-base-deep px-3
                         text-xs text-crema disabled:opacity-45"
            >
              {AUTOPLAY_DELAYS.map((delay) => (
                <option key={delay.ms} value={delay.ms}>
                  {delay.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </section>
  );
}

function DealSequence({ phase, playerCount }) {
  const dealCount = Math.min(Math.max(playerCount * 3, 6), 12);
  const destinations = [
    [-118, -92], [118, 92], [-76, -112], [76, 112], [-142, -58], [142, 58],
    [-126, 76], [126, -76], [-52, -124], [52, 124], [-154, 12], [154, -12],
  ];

  return (
    <div
      className={`deal-sequence deal-sequence--${phase}`}
      data-testid="deal-sequence"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="deal-sequence__halo" />
      <div className="deal-sequence__visual" aria-hidden="true">
        {phase === "shuffle" ? (
          Array.from({ length: 4 }, (_, index) => (
            <span
              key={index}
              className="deal-sequence__shuffle-card"
              style={{
                "--shuffle-offset": `${index * 2}px`,
                "--shuffle-angle": `${(index - 1.5) * 2}deg`,
                "--shuffle-left": `${-34 + index * 3}px`,
                "--shuffle-right": `${34 - index * 2}px`,
                "--shuffle-delay": `${index * -70}ms`,
              }}
            >
              <CardBack className="spanish-card-back--deal" />
            </span>
          ))
        ) : (
          Array.from({ length: dealCount }, (_, index) => {
            const [x, y] = destinations[index];
            return (
              <span
                key={index}
                className="deal-sequence__flying-card"
                style={{
                  "--deal-x": `${x}px`,
                  "--deal-y": `${y}px`,
                  "--deal-delay": `${index * 55}ms`,
                }}
              >
                <CardBack className="spanish-card-back--deal" />
              </span>
            );
          })
        )}
      </div>
      <div className="deal-sequence__message glass-panel">
        <span className="deal-sequence__eyebrow">Nueva mano</span>
        <strong>{phase === "shuffle" ? "Mezclando el mazo…" : "Repartiendo cartas…"}</strong>
      </div>
    </div>
  );
}

function CardFlight({ flight }) {
  const cardLabel = flight.card.tapada
    ? "una carta boca abajo"
    : `${flight.card.numero} de ${flight.card.palo}`;
  return (
    <div
      className="card-flight-status"
      role="status"
      aria-live="polite"
      data-testid={`card-flight-${flight.playerName}`}
    >
      <span className="sr-only">{flight.playerName} jugó {cardLabel}</span>
      <span
        className="card-flight"
        aria-hidden="true"
        style={{
          left: `${flight.from.x}px`,
          top: `${flight.from.y}px`,
          "--flight-x": `${flight.dx}px`,
          "--flight-y": `${flight.dy}px`,
          "--flight-mid-x": `${flight.midX}px`,
          "--flight-mid-y": `${flight.midY}px`,
        }}
      >
        {flight.card.tapada ? (
          <CardBack className="spanish-card-back--trick" />
        ) : (
          <SpanishCard card={flight.card} size="trick" />
        )}
      </span>
    </div>
  );
}

function SpectatorTrick({
  players,
  waitStatus = null,
  receivingPlayer = null,
}) {
  const columns = players.length > 2 ? "sm:grid-cols-4" : "sm:grid-cols-2";
  const trickNumber = Math.max(
    0,
    ...players.map((player) => (player.played || []).length)
  );
  // Keep the hand history visible: the newest card sits on top of a compact
  // stack so players can still identify the previous plays without enlarging
  // the table dramatically.
  const playedCards = new Map(
    players.map((player) => [player.name, player.played || []])
  );

  return (
    <section
      className="spectator-trick relative z-20 my-3 overflow-hidden rounded-[2rem]
                 border border-oro/25 px-3 pb-3 pt-8
                 shadow-[inset_0_0_36px_rgba(0,0,0,0.38),0_10px_28px_rgba(0,0,0,0.22)]"
      style={{
        background:
          "radial-gradient(ellipse at center, rgba(79,145,91,.68) 0%, rgba(31,91,61,.88) 62%, rgba(12,54,39,.96) 100%)",
      }}
      data-testid="spectator-trick"
      aria-label="Paño de cartas jugadas"
    >
      <div className="pointer-events-none absolute inset-y-5 left-1/2 border-l
                      border-dashed border-crema/12" />
      <h3
        className={
          "absolute left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 " +
          "items-center justify-center gap-2 whitespace-nowrap bg-base-deep/90 px-4 py-1 " +
          "text-center font-bold uppercase " +
          (waitStatus
            ? "top-2 rounded-full border border-teal/30 " +
              "text-[0.62rem] tracking-[0.08em] text-teal"
            : "top-0 rounded-b-xl border-x border-b border-oro/25 " +
              "text-[0.58rem] tracking-[0.24em] text-oro/80")
        }
        data-testid={waitStatus ? "table-wait-status" : undefined}
        aria-live="polite"
      >
        {waitStatus ? (
          <>
            <Spinner testId="step-wait-spinner" />
            <span className="truncate">{waitStatus}</span>
          </>
        ) : (
          <>{trickNumber > 0 ? `En juego: ${vueltaLabel(trickNumber).toLowerCase()}` : "En juego"}</>
        )}
      </h3>
      <div className={`spectator-trick__grid grid h-full grid-cols-2 gap-2 ${columns}`}>
        {players.map((player) => (
          <PlayedCardsSpot
            key={player.name}
            player={player}
            cards={playedCards.get(player.name) || []}
            receiving={receivingPlayer === player.name}
          />
        ))}
      </div>
    </section>
  );
}

function TableCallChat({ players, events, current }) {
  const logRef = useRef(null);
  const messages = (events || []).filter(
    (event) => event.type === "call" || event.type === "call_response"
  );
  if (messages.length === 0 && current?.player) {
    messages.push({
      id: "legacy-current-call",
      type: "call",
      player: current.player,
      call: current.call,
    });
  }
  const lastMessageId = messages.at(-1)?.id;
  const respondingPlayer = current?.live ? current.responder : null;
  const participantMeta = new Map(
    players.map((player, index) => [player.name, {
      side: index % 2 === 0 ? "left" : "right",
      tone: CHAT_TONES[index % CHAT_TONES.length],
    }])
  );

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [lastMessageId]);

  return (
    <section
      className="table-call-chat table-call-chat--full-height"
      data-testid="table-call-chat"
      aria-label="Conversación de cantos de la mesa"
    >
      <header className="table-call-chat__header">
        <div>
          <span>Conversación</span>
          <strong>Mesa en vivo</strong>
        </div>
        <small>{messages.length} mensaje{messages.length === 1 ? "" : "s"}</small>
      </header>
      {messages.length > 0 ? (
        <div
          className="table-call-chat__log"
          data-testid="call-announcement-table"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          ref={logRef}
        >
          {messages.map((event) => {
            const isResponse = event.type === "call_response";
            const meta = participantMeta.get(event.player) || {
              side: "left",
              tone: "teal",
            };
            return (
              <article
                key={event.id}
                className={
                  `table-call-chat__bubble table-call-chat__bubble--${meta.side} ` +
                  `table-call-chat__bubble--${meta.tone}`
                }
                data-testid={`call-chat-message-${event.id}`}
              >
                <header>
                  <strong>{event.player}</strong>
                  <span>#{event.id}</span>
                </header>
                <p>
                  {isResponse
                    ? CALL_RESPONSE_LABELS[event.response] || event.response
                    : `¡${CALL_LABELS[event.call] || event.call}!`}
                </p>
                <small>
                  {isResponse
                    ? `respondió a ${CALL_LABELS[event.call] || event.call}`
                    : "cantó"}
                </small>
              </article>
            );
          })}
          {respondingPlayer && (
            <p
              className={
                "table-call-chat__typing " +
                `table-call-chat__typing--${participantMeta.get(respondingPlayer)?.side || "left"}`
              }
              data-testid={`call-typing-${respondingPlayer}`}
            >
              <Spinner /> {respondingPlayer} está pensando…
            </p>
          )}
        </div>
      ) : (
        <p
          className="table-call-chat__empty"
          data-testid={respondingPlayer
            ? `call-typing-${respondingPlayer}`
            : "no-call-status-table"}
        >
          {respondingPlayer
            ? <><Spinner /> {respondingPlayer} está pensando…</>
            : "Todavía no hubo cantos"}
        </p>
      )}
    </section>
  );
}

function PlayedCardsSpot({ player, cards, receiving }) {
  const isStacked = cards.length > 1;
  return (
    <div
      className="trick-seat flex min-w-0 flex-col items-center justify-center gap-2
                 rounded-xl border border-crema/8 bg-black/8 px-2 py-2"
      data-testid={`played-zone-${player.name}`}
      data-flight-target={playerDomKey(player.name)}
    >
      <span className="max-w-full truncate text-[0.65rem] font-semibold text-crema/75">
        {player.name}
      </span>
      <div
        className={`trick-card-stack ${isStacked ? "trick-card-stack--stacked" : "trick-card-stack--single"}`}
        aria-label={`Cartas jugadas por ${player.name}`}
        data-testid={`played-stack-${player.name}`}
      >
        {cards.map((card, index) => (
          <span
            key={`${card.palo || "tapada"}-${card.numero || index}-${index}`}
            className="trick-card-stack__layer"
            style={{ "--stack-index": index, "--stack-size": cards.length }}
            data-testid={`played-card-layer-${player.name}-${index}`}
          >
            <PlayedCard
              card={card}
              playerName={player.name}
              index={index}
              receiving={receiving && index === cards.length - 1}
            />
          </span>
        ))}
        {cards.length === 0 && (
          <span
            className="trick-placeholder rounded-lg border border-dashed border-crema/22
                       bg-black/10 shadow-inner shadow-black/20"
            data-testid={`played-placeholder-${player.name}-0`}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}

function PlayedCard({ card, playerName, index, receiving }) {
  const landingClass = `trick-card-landing ${receiving ? "trick-card--receiving" : ""}`;
  if (card.tapada) {
    return (
      <CardBack
        className={`spanish-card-back--trick mini-carta tapada ${landingClass}`}
        testid={`played-card-${playerName}-${index}`}
      />
    );
  }

  return (
    <SpanishCard
      card={card}
      size="trick"
      className={`mini-carta ${landingClass}`}
      testid={`played-card-${playerName}-${index}`}
    />
  );
}

function SpectatorTeam({ team, mano, turn, side }) {
  const displayName = teamDisplayName(team);
  return (
    <div
      className="spectator-team relative z-20 min-w-0"
      data-testid={`spectator-team-${team.name}`}
    >
      <p
        className="spectator-team-label mb-1 truncate text-center text-[0.58rem] font-bold uppercase
                   tracking-[0.22em] text-crema/45"
        data-testid={`spectator-team-label-${team.name}`}
        title={team.players.length === 1 ? `Jugador · ${displayName}` : displayName}
      >
        {team.players.length === 1 ? `Jugador · ${displayName}` : displayName}
      </p>
      <div
        className="flex items-start justify-evenly gap-3"
        data-testid={`spectator-team-players-${team.name}`}
      >
        {team.players.map((player) => (
          <div
            key={player.name}
            className={`spectator-player-cluster spectator-player-cluster--${side}`}
          >
            <article
              data-testid={`spectator-player-${player.name}`}
              className={
                "spectator-player-panel spectator-player-card min-w-0 w-full max-w-sm rounded-2xl border " +
                "bg-black/20 px-3 py-2.5 " +
                "transition duration-300 sm:px-4 " +
                (mano === player.name ? "spectator-player-card--mano " : "") +
                (turn === player.name
                  ? "border-teal/70 shadow-[0_0_28px_rgba(46,230,196,0.2)]"
                  : "border-crema/10")
              }
            >
            <header className="spectator-player-header flex min-w-0 flex-nowrap items-center justify-center gap-1.5">
              <PlayerKindIcon player={player} />
              <h3
                className="spectator-player-name min-w-0 flex-1 truncate font-serif-display text-sm font-bold text-crema sm:text-base"
                data-testid={`spectator-player-name-${player.name}`}
                title={player.name}
              >
                {player.name}
              </h3>
              {mano === player.name && (
                <span className="rounded-full border border-oro/45 bg-oro/10 px-1.5 py-0.5
                                 text-[0.52rem] font-bold uppercase tracking-wide text-oro">
                  Mano
                </span>
              )}
              {turn === player.name && (
                <span className="animate-pulso rounded-full border border-teal/45 bg-teal/10
                                 px-1.5 py-0.5 text-[0.52rem] font-bold uppercase
                                 tracking-wide text-teal">
                  Jugando
                </span>
              )}
            </header>
            <div className="spectator-player-agent">
              <AgentIdentity player={player} className="text-center" />
            </div>
            <div
              className="spectator-hand flex items-center justify-center gap-1.5 sm:gap-2"
              data-testid={`spectator-hand-${player.name}`}
              data-flight-hand={playerDomKey(player.name)}
              aria-label={`Mano de ${player.name}`}
            >
              {(player.hand || []).map((card, index) => (
                <SpectatorCard
                  key={`${card.palo}-${card.numero}-${index}`}
                  card={card}
                  playerName={player.name}
                  index={index}
                />
              ))}
              {Array.from({ length: Math.max(0, 3 - (player.hand || []).length) }, (_, index) => (
                <span
                  key={`empty-${index}`}
                  className="spectator-hand-placeholder"
                  data-testid={`spectator-hand-placeholder-${player.name}-${index}`}
                  aria-hidden="true"
                />
              ))}
              {(player.hand || []).length === 0 && (
                <span className="sr-only">{player.name} ya no tiene cartas en la mano</span>
              )}
            </div>
            </article>
          </div>
        ))}
      </div>
    </div>
  );
}

function SpectatorCard({ card, playerName, index }) {
  return (
    <SpanishCard
      card={card}
      size="spectator"
      className="animate-jugar"
      testid={`spectator-card-${playerName}-${index}`}
    />
  );
}

// Ícono junto al nombre: persona para humanos, robot para agentes LLM.
function PlayerKindIcon({ player }) {
  const llm = Boolean(player?.agent);
  const label = llm ? "Agente LLM" : "Humano";
  return (
    <span
      className={`player-kind player-kind--${llm ? "llm" : "humano"}`}
      role="img"
      aria-label={label}
      title={label}
      data-testid={`player-kind-${player?.name}`}
    >
      {llm ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2v3" />
          <circle cx="12" cy="2" r="1" />
          <rect x="4" y="6" width="16" height="13" rx="3.5" />
          <circle cx="9" cy="12" r="1.6" />
          <circle cx="15" cy="12" r="1.6" />
          <path d="M9 16h6M2 11v4M22 11v4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
        </svg>
      )}
    </span>
  );
}

function AgentIdentity({ player, className = "" }) {
  if (!player.agent) return null;
  const bluffLevel = player.agent.bluff_level;
  const bluffLabel = BLUFF_LABELS[bluffLevel] || bluffLevel;
  return (
    <div className={`agent-meta mx-auto flex min-w-0 max-w-full flex-nowrap items-center
                    justify-center gap-1.5 overflow-hidden ${className}`}>
      <p
        className="agent-identity min-w-0 max-w-full flex-[1_1_auto] truncate rounded-full border border-teal/30
                   bg-teal/10 px-2 py-1 text-[0.66rem] font-bold tracking-[0.035em]
                   text-teal/90"
        data-testid={`agent-identity-${player.name}`}
        title={llmIdentity(player.agent)}
      >
        LLM · {llmIdentity(player.agent)}
      </p>
      {bluffLevel && (
        <p
          className={`picardia-badge picardia-badge--${bluffLevel}`}
          data-testid={`picardia-${player.name}`}
          title={`Nivel de picardía: ${bluffLabel}`}
        >
          <span aria-hidden="true">◆</span>
          Picardía · {bluffLabel}
        </p>
      )}
    </div>
  );
}

function PlayerSlot({ player, isMano, isTurn, side, dataTestid,
                      onSena, senaAbierta, senas, onElegirSena,
                      presence = null, onInvite = null }) {
  const sideClass = "self-center";
  return (
    <div
      className={
        `slot ${side} ${isTurn ? "turno" : ""} ${isMano ? "slot--mano" : ""} ` +
        `player-slot-panel glass-panel min-w-0 max-w-full overflow-hidden rounded-xl ` +
        `px-3 py-2 outline outline-2 outline-transparent ` +
        `transition-shadow duration-200 ${sideClass} ` +
        (isTurn ? "shadow-[0_0_14px_rgba(46,230,196,0.4)] outline-teal!" : "")
      }
      data-testid={dataTestid}
    >
      <div
        className="nombre-jugador flex min-w-0 items-center gap-1.5 text-[0.95rem] text-crema"
        title={player.name}
      >
        <PlayerKindIcon player={player} />
        <span className="min-w-0 flex-1 truncate font-semibold">{player.name}</span>
        {isMano && <span className="chip inline-block ml-1.5 rounded-full bg-oro/20 border border-oro/50 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wide text-oro">MANO</span>}
        {isTurn && <span className="chip turno inline-block ml-1.5 rounded-full bg-teal/20 border border-teal/50 px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wide text-teal animate-pulso">JUGANDO</span>}
      </div>
      <AgentIdentity player={player} className="mt-1" />
      {presence && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2" data-testid={`presencia-${player.name}`}>
          <span
            className={
              "rounded-full border px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wide " +
              (presence === "presente"
                ? "border-teal/50 bg-teal/15 text-teal"
                : "border-crema/30 bg-crema/10 text-crema/70")
            }
          >
            {presence === "presente" ? "● Presente" : "○ Ausente"}
          </span>
          {presence === "ausente" && onInvite && (
            <button
              type="button"
              onClick={onInvite}
              data-testid={`invitar-${player.name}`}
              className="rounded-full bg-oro px-3 py-1 text-[0.72rem] font-bold text-tinta hover:brightness-110"
            >
              ✉ Invitar con QR o link
            </button>
          )}
        </div>
      )}
      {onSena && (
        <div className="zona-senas relative inline-block">
          <button
            type="button"
            className="btn-sena glass-panel rounded-full px-3 py-1 text-xs font-normal
                       text-crema opacity-85 transition hover:opacity-100"
            data-testid={`btn-sena-${player.name}`}
            onClick={onSena}
            title="Enviar una seña a tu compañero"
          >
            😉 Seña
          </button>
          {senaAbierta && (
            <div
              className="paleta-senas glass-panel absolute left-1/2 top-[calc(100%+6px)] z-30
                         flex -translate-x-1/2 gap-1 rounded-full px-2 py-1"
              data-testid="paleta-senas"
            >
              {senas.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => onElegirSena(s)}
                  className="rounded-full px-2 py-1 text-xs text-crema
                             transition hover:bg-white/15"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
