import React from "react";

const LABELS = {
  envido: "Envido",
  real_envido: "Real Envido",
  falta_envido: "Falta Envido",
  truco: "Truco",
  retruco: "Retruco",
  vale_cuatro: "Vale Cuatro",
  quiero: "Quiero",
  no_quiero: "No Quiero",
  paso: "Paso",
  irse_al_mazo: "Irse al mazo",
  flor: "¡Flor!",
  con_flor_quiero: "Con flor quiero",
  con_flor_me_achico: "Con flor me achico",
  contraflor: "Contraflor",
  contraflor_al_resto: "Contraflor al resto",
};

export function actionLabel(opt) {
  return LABELS[opt] || opt;
}

export default function Actions({ pending, onAction, suggested = null, lamp = null }) {
  if (!pending) return null;
  const { decision, options } = pending;

  // "paso" se envía al motor como "no_envido": ambos nombres marcan el mismo botón.
  const isSuggested = (opt) =>
    suggested != null && (suggested === opt || (opt === "paso" && suggested === "no_envido"));

  let buttons = [];
  if (decision === "offer") {
    buttons = options; // ["paso", "envido", ("flor")]
  } else if (decision === "action") {
    buttons = [...options.filter((o) => o !== "jugar")];
  } else if (decision === "response") {
    buttons = options;
  }

  return (
    <div
      className="acciones flex flex-wrap justify-center gap-2"
      data-testid="acciones"
    >
      {buttons.map((opt) => {
        const button = (
        <button
          type="button"
          key={opt}
          data-testid={`accion-${opt}`}
          aria-description={isSuggested(opt) ? "Sugerida por el asesor" : undefined}
          className={
            `accion ${opt.startsWith("no_") ? "neg" : "pos"} ` +
            (isSuggested(opt) ? "accion--sugerida " : "") +
            "rounded-full px-5 py-2 font-serif-display font-bold shadow-lg " +
            "shadow-black/35 transition hover:brightness-110 " +
            (opt.startsWith("no_")
              ? "bg-rojo/85 text-white"
              : "bg-teal/20 border border-teal/50 text-teal " +
                "shadow-[0_0_16px_rgba(46,230,196,0.18)] hover:bg-teal/30")
          }
          onClick={() =>
            onAction(
              decision === "offer"
                ? { respond: opt === "paso" ? "paso" : opt }
                : decision === "response"
                  ? { respond: opt }
                  : { call: opt }
            )
          }
        >
          {actionLabel(opt)}
        </button>
        );
        // La lamparita va al lado del botón, no adentro: tocarla no juega.
        return isSuggested(opt) && lamp ? (
          <span key={opt} className="accion-con-idea">{button}{lamp}</span>
        ) : button;
      })}
    </div>
  );
}
