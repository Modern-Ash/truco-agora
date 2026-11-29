import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

// Invitación a la mesa desde otro dispositivo: QR para escanear con el
// celular, link para copiar o compartir, y qué asientos siguen libres.
export default function InviteDialog({ matchId, seats, claimedSeats, onClose }) {
  const link = `${window.location.origin}/mesa?match=${matchId}`;
  const [qr, setQr] = useState(null);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef(null);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: "#16211c", light: "#f7f3ea" } })
      .then((url) => alive && setQr(url))
      .catch(() => alive && setQr(null));
    return () => { alive = false; };
  }, [link]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      /* sin portapapeles: el link queda visible para copiarlo a mano */
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "Truco Agora", text: "¡Vení a jugar al truco!", url: link });
    } catch {
      /* cancelado por el usuario */
    }
  }

  const claimed = new Set(claimedSeats || []);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-base-deep/80 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        data-testid="invite-dialog"
        className="glass-panel flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl
                   px-6 py-5 text-center text-crema shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="invite-title" className="font-serif-display text-xl font-bold">
          Invitá a jugar
        </h2>
        <p className="text-sm text-crema/70">
          Escaneá el QR con el otro celular o mandale el link. Quien lo abra elige su asiento.
        </p>
        {qr ? (
          <img src={qr} alt="Código QR con el link de la mesa" width="220" height="220"
               className="rounded-lg" data-testid="invite-qr" />
        ) : (
          <div className="h-[220px] w-[220px] rounded-lg bg-crema/10" aria-hidden="true" />
        )}
        <input
          readOnly
          value={link}
          aria-label="Link de la mesa"
          data-testid="invite-link"
          className="w-full rounded-lg border border-crema/20 bg-black/30 px-3 py-2 text-xs text-crema"
          onFocus={(e) => e.target.select()}
        />
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" data-testid="copiar-invitacion" onClick={copy}
                  className="rounded-full border border-teal/50 bg-teal/20 px-4 py-1.5 text-sm font-bold text-teal">
            {copied ? "¡Copiado!" : "Copiar link"}
          </button>
          {typeof navigator.share === "function" && (
            <button type="button" onClick={share}
                    className="rounded-full border border-teal/50 bg-teal/20 px-4 py-1.5 text-sm font-bold text-teal">
              Compartir
            </button>
          )}
        </div>
        {seats.length > 0 && (
          <ul className="w-full text-left text-sm" data-testid="invite-seats">
            {seats.map((name) => (
              <li key={name} className="flex justify-between border-t border-crema/10 py-1.5">
                <span>🪑 {name}</span>
                <span className={claimed.has(name) ? "text-crema/50" : "text-teal"}>
                  {claimed.has(name) ? "ocupado" : "libre"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" ref={closeRef} onClick={onClose}
                className="mt-1 text-sm text-crema/60 underline">
          Cerrar
        </button>
      </section>
    </div>
  );
}
