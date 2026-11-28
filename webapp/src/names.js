/** Nombres por defecto para el Lobby: equipos (colectividad) y jugadores
 * (humano al azar, o una mascota del proveedor si el asiento es un agente). */

export const NOMBRES_EQUIPOS = [
  "Boca", "River", "Racing", "Independiente", "San Lorenzo",
  "Rosario", "Mendoza", "Córdoba", "Salta", "Tucumán",
  "Patagonia", "La Pampa",
];

export const NOMBRES_HUMANOS = [
  "Fede", "Sofi", "Nico", "Vale", "Tomi", "Juli",
  "Santi", "Cami", "Bruno", "Agus", "Lauti", "Mica",
];

export const NOMBRES_AGENTES = [
  "CPU-Ñ7", "Bot Basto", "Androide-3", "RoboTruco", "Máquina-9",
  "Ciborg-Espada", "Unidad-42", "IA-Malas",
];

// Los nombres agénticos siguen siendo nombres de jugador, pero hacen visible
// de un vistazo qué familia de LLM está sentada en la mesa.
export const NOMBRES_AGENTES_POR_PROVEEDOR = {
  codex: ["Codexito", "Codexín", "Codexón"],
  claude: ["Claudito", "Claudina", "ClaudeBot"],
  opencode: ["OpenCodito", "OpenCodeño", "Codecito"],
  ollama: ["Ollamita", "Ollamero", "Llamita"],
};

/** Elige `count` elementos distintos de `pool` sin reemplazo. */
export function pickUnique(pool, count) {
  const copy = [...pool];
  const out = [];
  for (let i = 0; i < count && copy.length; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
}

/** Elige un nombre de `pool` evitando los ya usados en `excluded`. */
export function pickName(pool, excluded = []) {
  const filtered = pool.filter((n) => !excluded.includes(n));
  const source = filtered.length ? filtered : pool;
  return pickUnique(source, 1)[0];
}

export function poolFor(kind) {
  return kind === "agent" ? NOMBRES_AGENTES : NOMBRES_HUMANOS;
}

/** Elige una identidad simpática y única para un agente según su proveedor. */
export function pickAgentName(provider, excluded = []) {
  const pool = NOMBRES_AGENTES_POR_PROVEEDOR[provider] || NOMBRES_AGENTES;
  const candidate = pickName(pool, excluded);
  if (!excluded.includes(candidate)) return candidate;

  // Hay más asientos que apodos en un proveedor: conserva la marca y agrega
  // un ordinal para no colisionar con otro jugador de la misma familia.
  let ordinal = 2;
  while (excluded.includes(`${candidate} ${ordinal}`)) ordinal += 1;
  return `${candidate} ${ordinal}`;
}
