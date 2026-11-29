import React, { useEffect, useRef, useState } from "react";

// Lamparita del asesor: la sugerencia se ve solo al tocarla, en un globito
// que no tapa la mesa. Es un botón propio para no disparar la jugada.
export default function AdviceLamp({ children, className = "" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <span ref={ref} className={`advice-lamp ${className}`}>
      <button
        type="button"
        className="advice-lamp__button"
        aria-label="Ver la sugerencia del asesor"
        aria-expanded={open}
        data-testid="asesor-lampara"
        onClick={() => setOpen((v) => !v)}
      >
        💡
      </button>
      {open && (
        <span className="advice-tip" role="tooltip" data-testid="llm-advice">
          {children}
        </span>
      )}
    </span>
  );
}
