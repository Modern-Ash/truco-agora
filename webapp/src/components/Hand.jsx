import React, { useEffect, useState } from "react";
import SpanishCard, { CardBack } from "./SpanishCard.jsx";
import { paloName } from "../cartas.js";

export function CardFace({ card, onClick, disabled, testid, className = "", pressed }) {
  return (
    <SpanishCard
      card={card}
      onClick={onClick}
      disabled={disabled}
      testid={testid}
      className={className}
      pressed={pressed}
    />
  );
}

const cardKey = (c) => `${c.palo}-${c.numero}`;

// Dos toques para jugar: tocar elige la carta, "Jugar" la tira.
// Evita jugadas accidentales en pantallas táctiles.
export default function Hand({ cards, myTurn, onPlay }) {
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!myTurn) setSelected(null);
  }, [myTurn]);

  useEffect(() => {
    if (selected && !(cards || []).some((c) => cardKey(c) === selected)) {
      setSelected(null);
    }
  }, [cards, selected]);

  if (!cards || cards.length === 0) {
    return (
      <div
        className="mano vacia flex min-h-[118px] items-center gap-2.5"
        data-testid="mano"
      >
        <CardBack className="spanish-card-back--hand" />
      </div>
    );
  }

  const chosen = cards.find((c) => cardKey(c) === selected) || null;

  return (
    <div className="flex w-full flex-col items-center gap-2" data-testid="mano-wrap">
      <div
        className={"mano flex min-h-[118px] items-center gap-2.5 " + (myTurn ? "activa" : "")}
        data-testid="mano"
      >
        {cards.map((c, i) => {
          const isSelected = cardKey(c) === selected;
          return (
            <CardFace
              key={`${c.palo}-${c.numero}-${i}`}
              card={c}
              testid={`carta-${c.palo}-${c.numero}`}
              disabled={!myTurn}
              className={isSelected ? "carta-elegida" : ""}
              pressed={myTurn ? isSelected : undefined}
              onClick={() => setSelected(isSelected ? null : cardKey(c))}
            />
          );
        })}
      </div>
      {myTurn && chosen && (
        <button
          type="button"
          data-testid="confirmar-carta"
          className="min-h-11 rounded-full bg-crema px-6 py-2 font-bold text-tinta"
          onClick={() => {
            onPlay(chosen);
            setSelected(null);
          }}
        >
          Jugar {chosen.numero} de {paloName(chosen.palo)}
        </button>
      )}
    </div>
  );
}
