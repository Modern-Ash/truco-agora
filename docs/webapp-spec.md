# Spec: Webapp React multijugador de Truco Argentino (`truco-webapp-v1`)

Fuente reglas: https://www.bureaudejuegos.com/reglas-truco/
Backend: la API REST por turnos (`truco/api.py`, spec en `docs/api-spec.md`).

## Decisiones

- **Stack**: React 18 + Vite (JS/JSX, sin TypeScript en v1). Sin librerías
  de UI: CSS puro con tema de mesa de cartas.
- **Multijugador**: multi-dispositivo por polling del estado
  (`GET /matches/{id}/state?player=NOMBRE`, intervalo 1 s). Cada navegador
  reclama un asiento de la partida; solo ve sus propias cartas porque el
  estado es por jugador.
- **Asientos**: la API crea todos los jugadores al crear la partida. El
  creador configura modo/target y nombres de asientos, comparte el link
  `/mesa?match=ID`; si hay un solo asiento humano se abre automáticamente;
  con varios humanos cada quien elige uno (queda guardado en localStorage).
  Los asientos sin reclamar se juegan como "esperando" y no
  muestran cartas a nadie salvo su dueño.
- **Reglas**: las ya implementadas en el motor/API. Flor y cartas tapadas
  quedan fuera de alcance (igual que en spec.md del motor).

## Vistas

### 1. Lobby (`/`)
- Elección de modalidad **1v1 / 2v2** y objetivo **15 / 30** puntos.
- Nombres de los asientos (por defecto "Jugador 1..4"), editable el propio.
- Botón **Repartir y jugar** → POST /matches → abre la mesa. En el celular el
  botón queda fijo abajo mientras se recorre el formulario.
- Campo para **pegar match_id o link** y unirse a una partida existente.

### 2. Selección de asiento (`/mesa?match=ID` sin asiento elegido)
- Solo aparece si hay varios asientos humanos; nunca ofrece asientos de agentes.
- Elegir uno lo **reserva** para este dispositivo
  (`POST /matches/{id}/seats/{nombre}/claim`): el token queda en
  `localStorage["truco:token:<match>:<nombre>"]` y el asiento en
  `localStorage["truco:seat:<match>"]`. Los asientos que reservó otro
  dispositivo aparecen deshabilitados como «ocupado»; si dos eligen a la vez,
  el segundo recibe el aviso.
- Si todos son agentes se abre la vista de espectador automáticamente. Si un
  navegador guardó un asiento de agente en una partida mixta, la mesa lo
  reemplaza por el único humano o vuelve a la elección de humanos.

### 3. Mesa (`/mesa?match=ID&seat=NOMBRE`)
Vista cenital estilo paño verde:
- **Composición adaptable**: en móvil se apilan marcador, rival, cartas en
  juego, mano y actividad con espacios cortos; en escritorio la actividad ocupa
  una columna alta junto al paño. El marcador deja de flotar sobre la mesa y
  la mano propia queda cerca de la baza.
- **Centro**: cartas de la mano actual frente a cada asiento, con la última
  carta por encima de las anteriores de esa mano. La vista de jugador muestra
  la lista acumulada de cartas
  jugadas en la mano actual para cada asiento (`you.played` y
  `others[].played` del snapshot). Al comenzar una mano nueva esas listas se
  vacían, por lo que «Cartas en la mesa» explica que todavía no se tiraron
  cartas y, si corresponde, que los puntos vinieron del envido. Fuera del paño,
  «Actividad de la partida» muestra en orden las cartas con su imagen,
  cantos, resultados de bazas y puntos de todas las manos, incluso tras recargar.
  En la vista de espectador
  las cartas de la mano actual quedan apiladas por jugador.
- **Indicadores**: chip "MANO" junto al jugador mano; resaltado del turno
  activo; ícono de **humano** o **agente LLM** junto a cada nombre. Mientras se
  espera al rival, un banner muestra el canto vigente.
- **Panel de decisión**: cuando te toca, una pregunta explícita y una ayuda
  corta ("¿Querés cantar envido?", "Te cantaron Truco", "Tirá una carta") con
  las opciones debajo.
- **Asesor LLM**: marca la opción sugerida con un aro dorado y una 💡 al
  costado. La sugerencia se lee solo al tocar la 💡, en un globito («Yo que vos,
  mandaría Envido · codex») que se cierra al tocar afuera o con Escape; tocar la
  lamparita no juega. Si sugiere una carta, la 💡 va junto a la pregunta.
  Mientras piensa, una 💡 tenue titila junto a la pregunta. Sin asesor
  configurado no se muestra nada.
- **Resultado de cada mano**: al terminar, un cartel con el ganador, los puntos
  por origen (envido, nivel de truco, mazo, «no quiso») y el tanteador; el mismo
  resumen queda en «Actividad de la partida». Las vueltas se nombran
  Primera, Segunda y Tercera.
- **Invitar**: con más de un asiento humano, el botón **✉ Invitar** junto al
  nombre abre un diálogo con QR, link para copiar o compartir y el estado libre
  u ocupado de cada asiento.
- **Rivales**: arriba (1v1) o arriba y costados (2v2, compañero enfrente).
  Mostran dorso de carta por cada carta jugada en la baza actual.
- **Mano propia** (abajo): 3 cartas españolas renderizadas en CSS (palo +
  número), abanico. Se juega en **dos toques**: tocar una carta la elige y el
  botón «Jugar N de palo» la tira (`POST /actions play_card`); tocarla de nuevo
  la suelta. Deshabilitada fuera de turno y mientras se responde un canto. La
  opción «Tirar la carta boca abajo» va debajo de la mano.
- **Acciones contextuales** según `pending.options` de la API:
  - oferta: `Envido` / `Paso`
  - acción: `Truco` (+ escaladas si disponibles) / `Irse al mazo`
  - respuesta: `Quiero` / `No quiero` / contracantas legales
- **Marcador** (esquina, estilo pizarra): puntaje por equipo con zonas
  **malas/buenas** (0–14 / 15–29 a 30; 0–14 / 15 a 15), indicador de quién
  gana el chico.
- **Fin de partida**: overlay con ganador y botón **Revancha**
  (crea partida nueva con misma configuración).
- **Estado de conexión**: si el polling falla se muestra aviso; polling se
  reanuda solo.

### Diagnóstico de cartas que no aparecen en «Baza actual»

La mesa no reconstruye cartas jugadas a partir de la mano visible: renderiza
únicamente los arreglos `played` que entrega `GET /matches/{id}/state?player=NOMBRE`.
Si `you.hand` todavía contiene tres cartas y todos los `played` están vacíos,
la mano aún no tuvo ninguna jugada; es el estado que muestra la captura de
Santi y Codexito. El puntaje puede ser mayor que cero por manos anteriores,
pero la secuencia de esas manos se consulta en «Actividad de la partida».

Para comprobar una ausencia inesperada, consultar el snapshot después de que
se resuelva `play_card` o el paso de un agente: la carta debe figurar en el
`played` del asiento correspondiente y la mano de ese jugador debe tener una
carta menos. Durante la resolución de un paso puede aparecer brevemente
«Esperando a que se resuelva la jugada»; la carta se muestra cuando la API
publica el siguiente estado. Si el snapshot ya incluye la carta pero la mesa
no la muestra, revisar el render de `PlayedCardsSpot` en
`webapp/src/components/Table.jsx`. Si el snapshot aún no la incluye, revisar
la resolución del paso en la API y el motor.

## Flujo de referencia (criterio flujo completo)

1. A crea partida 1v1 a 15 → comparte link.
2. B abre el link, elige el otro asiento.
3. A ve oferta de envido → canta Envido; B ve banner → No quiere (+1 A).
4. Ambos juegan sus cartas por turnos hasta resolver la mano (bazas en el
   centro se van apilando por ronda).
5. Marcador refleja los puntos; siguiente mano reparte 3 nuevas cartas
   (mano alterna según API).

## Criterios de aceptación (trazados al work item `truco-webapp-v1`)

- `web-lobby`: lobby crea/participa partidas 1v1/2v2 a 15/30.
- `web-mesa-central`: vista cenital con bazas centrales, mazo, chips
  MANO/turno y banner de canto vigente.
- `web-reparto`: mano propia de 3 cartas jugables que pasan a la baza.
- `web-cantos`: acciones contextuales exactas desde `pending.options`.
- `web-marcador`: malas/buenas + anuncio de fin de chico + revancha.
- `web-multijugador`: dos navegadores sincronizados por polling, cada uno
  solo ve sus cartas.
- `tests-web`: Vitest+Testing Library para lobby/mesa/acciones con API
  mockeada + E2E de integración Node contra uvicorn real (lobby→carta→
  canto→mano completa).

## Fuera de alcance

- WebSocket/SSE (polling basta para v1), autenticación, persistencia,
  flor, cartas tapadas, sonidos.
