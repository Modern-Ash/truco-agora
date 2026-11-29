# Truco Agora

Truco Argentino jugable en modalidad **1v1 o 2v2**, con participantes humanos y
agentes LLM, una interfaz web para jugadores y espectadores, y un ciclo de
desarrollo gobernado y auditable con [Agora](https://github.com/Modern-Ash/agora).

El proyecto funciona tanto como juego como laboratorio: permite comparar
proveedores y modelos, observar cómo toman decisiones los agentes y conservar en
Git las especificaciones, evidencias y aprobaciones que dieron forma a cada
feature.

Desarrollado por [Modern Ash](https://modern-ash.com/).

## Lugar en el ecosistema Agora

Truco Agora es la aplicación de referencia que hace visible el método en un
dominio pequeño y jugable. No implementa otra versión de Agora: utiliza el
protocolo y los registros del [Agora Core](https://github.com/Modern-Ash/agora),
y puede inspeccionarse con la superficie visual de
[Agora Studio](https://github.com/Modern-Ash/agora-studio).

| Proyecto | Qué aporta a la demo |
|---|---|
| [Agora Core](https://github.com/Modern-Ash/agora) | Gobierna roles, swarms, work items, Method Packs, gates, evidencia y persistencia Git/Markdown |
| [Agora Studio](https://github.com/Modern-Ash/agora-studio) | Permite explorar visualmente el estado, Activity, lifecycle, especificaciones, artefactos y aprobaciones |
| [Truco Agora](https://github.com/Modern-Ash/truco-agora) | Ejecuta el producto: partida humana/LLM, descubrimiento de proveedores, fallback seguro, API, UI y pruebas |

```mermaid
flowchart LR
    C[Agora Core\nreglas del proceso] --> R[Registros .agora/\nGit + Markdown]
    C --> S[Agora Studio\ninspección visual]
    R --> S
    R --> T[Truco Agora\nproducto y laboratorio]
    T --> L[Proveedores LLM locales\nCLI / Ollama]
    T -. evidencia de runtime .-> R
```

El recorrido recomendado es: primero leer el [modelo de gobernanza de Core](https://github.com/Modern-Ash/agora#why-agora),
después abrir [Studio](https://github.com/Modern-Ash/agora-studio) para ver cómo se presenta el
estado y finalmente ejecutar este proyecto para observar agentes reales o `mock`. Las reglas de
Truco siguen siendo responsabilidad del motor de este repositorio; Agora decide quién puede actuar,
en qué fase y con qué evidencia, pero no reemplaza el dominio del juego.

<p align="center">
  <img src="docs/images/mesa-escritorio.png" width="100%" alt="Mesa de Truco Agora en escritorio: una persona juega contra un agente LLM. Arriba, el cartel con el resultado de la mano anterior; en el centro, el globo de pensamiento con la sugerencia del asesor; abajo, el panel de decisión 'Tirá una carta' con la opción Truco resaltada, la mano del jugador y, a la derecha, la actividad de la partida." />
</p>

<p align="center"><sub>Humano contra agente: cada panel indica si juega una persona o un LLM, el asesor piensa en voz alta y cada mano cierra con su resultado.</sub></p>

<p align="center"><a href="docs/media/truco-llama-vs-mistral.mp4"><b>▶ Ver el video: Llama 3.1 contra Mistral 7B jugando truco solos (57 s)</b></a></p>

> [!IMPORTANT]
> El motor LLM es experimental: un modelo puede interpretar incorrectamente una
> regla fija. Para partidas reproducibles o validación funcional use el motor
> `deterministic`. La decisión y sus mitigaciones están documentadas en
> [docs/llm-engine.md](docs/llm-engine.md).

## Qué incluye

| Área | Capacidades |
|---|---|
| Juego | Mazo español de 40 cartas, 1v1 y 2v2, partidas a 15 o 30 puntos, Envido, Real Envido, Falta Envido, Truco, Retruco, Vale Cuatro, Flor opcional, pardas, mazo y cartas tapadas |
| Participantes | Asientos humanos o agentes, nombres automáticos, equipos configurables y niveles de picardía `cauteloso`, `equilibrado` o `mentiroso` |
| LLM | Claude CLI, Codex CLI, OpenCode CLI, Ollama local y proveedor `mock` determinista para desarrollo y CI |
| Experiencia web | Lobby, selección de motores/modelos, mesa responsiva y pensada para celular, panel de decisión con preguntas claras, carta en dos toques, resultado de cada mano, asesor LLM como globo de pensamiento, ícono humano/LLM por jugador, marcador de cerillos, señas 2v2 y sonido |
| Juego remoto | Invitación con QR o link, asientos reservados por dispositivo con token secreto y partidas que sobreviven reinicios |
| Espectador | Partidas 100% LLM, avance manual o automático, manos visibles de los agentes y trazabilidad de cantos y jugadas |
| Backend | API FastAPI por turnos, persistencia SQLite con punto de control por mano, validación centralizada, diagnóstico vivo por partida y webapp compilada servida desde el mismo puerto |
| Observabilidad | Logs estructurados, correlación por `X-Request-ID`, archivo rotativo y eventos de sesión, motor, proveedor y controladores sin registrar prompts ni credenciales |
| Gobernanza | Swarms, work items, criterios, artefactos, evidencia y aprobaciones persistidos bajo `.agora/` |

## Qué demuestra este repositorio

Truco Agora es una demo ejecutable de un principio sencillo: un LLM puede
participar en un proceso tradicional de software sin convertirse en una caja
negra ni en la autoridad de las reglas. El dominio del juego funciona como un
proyecto pequeño pero real, con una especificación, decisiones de diseño,
implementación, pruebas y revisión humana.

La misma corrida puede observarse desde tres ángulos:

1. **Producto:** una partida de Truco con jugadores humanos, agentes o una
   combinación de ambos.
2. **Runtime:** el modelo, proveedor, decisión, tiempo de respuesta y fallback
   visible para cada agente.
3. **Proceso:** el work item de Agora, sus criterios, artefactos, sesiones,
   evidencia, aprobaciones y commits.

Esto permite enseñar la metodología con una aplicación que se puede iniciar en
local, inspeccionar con una API y reproducir en CI usando el proveedor `mock`.

## Recorrido visual

<p align="center">
  <img src="docs/images/configuration-walkthrough.png" width="100%" alt="Recorrido de configuración en tres pasos: modalidad, puntaje, variante y motor de reglas con los modelos detectados; un humano contra un agente Ollama con modelo y picardía; y dos agentes LLM (Codex y Ollama) con el ritmo de espectador activado." />
</p>

La configuración crece de forma progresiva sin exigir archivos manuales:

1. Se eligen modalidad, puntaje, variante y motor de reglas.
2. El backend descubre los proveedores y modelos disponibles en la máquina.
3. Cada asiento puede ser humano o agente y tener proveedor, modelo y picardía propios.
4. Cuando todos los asientos son agentes se habilita el ritmo de espectador.

## Arquitectura

```mermaid
flowchart LR
    H[Jugador humano] --> UI[React + Vite]
    S[Espectador] --> UI
    UI -->|REST / polling| API[FastAPI]
    API --> WC[WebController]
    API --> AC[LLMController]
    WC --> M{Motor elegido}
    AC --> M
    M --> D[Motor determinista]
    M --> L[Motor arbitrado por LLM]
    AC --> P{Proveedor}
    L --> P
    P --> MOCK[Mock]
    P --> CLAUDE[Claude CLI]
    P --> CODEX[Codex CLI]
    P --> OPENCODE[OpenCode CLI]
    P --> OLLAMA[Ollama HTTP local]
    API --> LOGS[Logs y diagnóstico]
    AGORA[Agora: roles, gates y evidencia] -. gobierna .-> UI
    AGORA -. gobierna .-> API
```

Las reglas legales se validan en el backend. Un agente jugador recibe únicamente
el estado visible y elige entre opciones permitidas; no puede inventar una carta
o una acción ilegal. El **motor** se configura por separado como determinista o
como árbitro LLM experimental.

## Requisitos

- Python 3.11 o posterior.
- Node.js 20 o posterior y npm.
- Git.
- Opcional: al menos uno de `claude`, `codex`, `opencode` u
  [Ollama](https://ollama.com/) para usar modelos reales. El modo `mock` no
  necesita credenciales ni servicios externos.
- Opcional: Agora CLI para inspeccionar y continuar el ciclo gobernado.

Para instalar el CLI de Agora de forma aislada (sin agregarlo a las
dependencias del juego):

```bash
uv tool install --force agora-framework
agora doctor
```

El CLI se ejecuta desde la raíz del repositorio y detecta el `.agora/` local.
Si se trabaja con una copia existente, `agora doctor` confirma la rama, el
Method Pack, el runtime configurado y que los registros generados se pueden
seguir en Git.

## Inicio rápido

```bash
git clone https://github.com/Modern-Ash/truco-agora.git
cd truco-agora

python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install fastapi uvicorn pydantic pytest httpx

cd webapp
npm install
npm run dev
```

`npm run dev` inicia el backend en `http://127.0.0.1:8000` y Vite en la URL
que informa la terminal, normalmente `http://localhost:5173`. Ambos procesos se
ven en la misma consola con los prefijos `[api]` y `[web]`. Deténgalos con
`Ctrl+C`.

### Demo reproducible de la metodología

Después de iniciar la aplicación, abre la URL de Vite y sigue este recorrido:

```mermaid
flowchart LR
    A[Objetivo de producto] --> B[Swarm Agora]
    B --> C[Work item]
    C --> D[Spec y criterios]
    D --> E[Plan]
    E --> F[Implementación]
    F --> G[Tests y evidencia]
    G --> H[Revisión humana]
    H --> I[Commit y PR]
    I --> J[Partida observable]
```

El repositorio ya conserva ejemplos de todas estas fases en `.agora/`. Para
inspeccionar el estado desde la raíz:

```bash
# Requiere tener instalado el CLI de Agora.
agora doctor                         # preflight del proyecto y herramientas
agora status                         # resumen del proyecto y atención pendiente
agora next                           # siguiente transición y actor responsable
agora activity list --limit 20      # ledger cronológico de eventos
agora validate                       # integridad de los registros persistidos
```

Para reproducir una nueva feature con el mismo método `spec-driven`, el flujo
mínimo es:

```bash
agora swarm create \
  --id truco-demo-feature \
  --objective "Add an observable, tested Truco feature" \
  --method spec-driven

agora swarm assign --swarm truco-demo-feature \
  --role spec-owner --actor project:owner
agora swarm assign --swarm truco-demo-feature \
  --role developer --actor project:agent

agora work create \
  --swarm truco-demo-feature \
  --id feature-work \
  --title "Implement the feature" \
  --description "Deliver the feature without bypassing the game engine" \
  --by project:owner \
  --criterion "behavior:The feature has an observable behavior" \
  --criterion "safety:Existing legal actions remain enforced" \
  --criterion "tests:Automated tests cover success and failure paths" \
  --required-artifact spec \
  --required-artifact implementation-plan \
  --required-artifact verification-report

agora next --swarm truco-demo-feature
agora run --actor project:owner --swarm truco-demo-feature --work feature-work
agora next --swarm truco-demo-feature
agora run --actor project:agent --swarm truco-demo-feature --work feature-work
agora activity list --swarm truco-demo-feature --work feature-work --limit 50
```

Cada `agora run` prepara una sesión gobernada para el actor asignado. El agente
recibe el contexto operativo desde Agora, actúa sólo dentro de las capacidades
de su rol y deja el resultado durable en `.agora/sessions/`. `agora next` es la
fuente de verdad para saber qué paso corresponde: si falta una spec, una
aprobación o evidencia, el comando lo muestra como bloqueo en vez de saltarlo.

El cierre de un work requiere evidencia y revisión explícita:

```bash
agora approval add \
  --swarm truco-demo-feature \
  --work feature-work \
  --role spec-owner \
  --by project:owner \
  --note "Reviewed behavior, evidence and regression results"

agora work transition \
  --swarm truco-demo-feature \
  --work feature-work \
  --to completed \
  --by project:owner

agora validate
```

El objetivo no es agregar burocracia a una partida: es hacer visible qué hizo
el agente, qué quedó registrado y qué decisión sigue necesitando una persona.

### Qué se construyó con ese proceso

El historial de `.agora/swarms/` muestra una evolución incremental, no un único
commit grande. Algunos work items completados que se pueden inspeccionar son:

| Work / swarm | Resultado observable |
|---|---|
| `truco-agora` | Motor inicial, reglas de Truco, CLI y primera demo gobernada |
| `truco-api` | API FastAPI stateful para crear partidas, consultar snapshots y enviar acciones |
| `truco-webapp` y `truco-config-ui` | Lobby, mesa de juego, espectadores y configuración de asientos |
| `truco-llm-providers` | Adaptadores pluggables para Claude, Codex, OpenCode, Ollama y `mock` |
| `truco-llm-engine` | Motor LLM experimental aislado del motor determinista de reglas |
| `004-truco-llm-autoplay` y `truco-step-mode` | Avance manual, autoplay y recuperación del flujo de espectador |
| `033-truco-backend-observability` y `035-truco-unified-dev-logs` | Eventos estructurados, correlación por request y logs visibles en `npm run dev` |
| `030-truco-opencode-live-models` y `017-truco-cli-catalog-fallback` | Catálogos locales y fallback de configuración cuando un CLI no responde |

Cada carpeta contiene el registro del swarm, sus interacciones, artefactos,
evidencia y eventos. Así, una persona puede pasar del README a un work item
concreto y comprobar cómo una decisión de diseño terminó en código y pruebas.

```mermaid
gitGraph
    commit id: "spec inicial"
    branch feature
    checkout feature
    commit id: "API y motor"
    commit id: "adaptadores LLM"
    commit id: "UI y observabilidad"
    checkout main
    merge feature tag: "work aprobado"
```

> [!NOTE]
> El supervisor espera el entorno virtual en `.venv/`. Si el puerto 8000 ya
> está ocupado por otro backend, se detiene con un mensaje explícito para no
> ocultar sus logs.

### Ejecutar cada capa por separado

```bash
# Terminal 1, desde la raíz
source .venv/bin/activate
python -m uvicorn truco.api:app --reload --host 127.0.0.1 --port 8000

# Terminal 2, desde webapp/
npm run dev:web
```

También puede usar `npm run dev:api` desde `webapp/` para iniciar solamente la
API con logging de depuración.

## Publicar en un servidor

La API puede servir la webapp compilada, así que alcanza con un solo proceso y
un solo puerto:

```bash
cd webapp && npm run build && cd ..
TRUCO_DB_PATH=./data/truco.sqlite3 TRUCO_LOG_LEVEL=INFO \
  .venv/bin/python -m uvicorn truco.api:app --host 127.0.0.1 --port 8010 --proxy-headers
```

- `TRUCO_DB_PATH` activa la persistencia SQLite de partidas y asientos. La
  carpeta `data/` está en `.gitignore`.
- Para exponerlo en internet, ponga delante un proxy o un túnel (por ejemplo
  `cloudflared`) que apunte a `http://127.0.0.1:8010`.
- Para actualizar la interfaz basta con volver a correr `npm run build`. Al
  reiniciar el backend, las partidas en curso se reanudan solas.

> [!WARNING]
> La API no tiene autenticación ni límite de uso. Si el servidor tiene
> instalados los CLIs de Claude, Codex u OpenCode, cualquier visitante puede
> crear partidas con agentes que los ejecutan con las credenciales de esa
> máquina. Para una instalación pública, use solo `mock`/Ollama o ponga la
> aplicación detrás de un control de acceso.

## Configuración LLM

Cada asiento agente define su propio `provider` y `model`. El motor de reglas
usa `engine`, `engine_provider` y `engine_model`, de forma independiente.

| Proveedor | Requisito | Ejemplo de modelo |
|---|---|---|
| `mock` | Ninguno | No aplica; respuesta determinista |
| `claude` | CLI `claude` autenticado | `sonnet`, `opus`, `haiku` o un id manual |
| `codex` | CLI `codex` autenticado | Modelo disponible en la configuración local |
| `opencode` | CLI `opencode` configurado | Modelo reportado por el CLI |
| `ollama` | Servicio local en `localhost:11434` | Un tag instalado, por ejemplo `llama3` |

Para Ollama:

```bash
ollama serve
ollama pull llama3
```

### Cómo se descubren los proveedores y modelos

El descubrimiento ocurre **en la máquina donde corre FastAPI**, no en el
navegador. Al montar el lobby, la UI consulta una vez cada proveedor disponible
y conserva el catálogo recibido para los selectores de motor y de asiento.
El endpoint es:

```http
GET /llm/models?provider=codex
```

Respuesta típica (el catálogo depende de la instalación local):

```json
{
  "provider": "codex",
  "available": true,
  "models": ["gpt-5.5", "gpt-5.6-sol"],
  "source": "cli",
  "allow_custom_model": true,
  "message": "2 modelo(s) detectado(s) por codex."
}
```

El backend aplica un timeout de descubrimiento de ocho segundos, no imprime
credenciales y registra sólo metadatos seguros (`provider`, `source`, cantidad
de modelos y duración). El algoritmo por proveedor es deliberadamente
explícito:

| Proveedor | Comprobación local | Catálogo | Qué ve el usuario si falla |
|---|---|---|---|
| `mock` | Integrado, sin proceso externo | Ningún modelo; decisiones deterministas | Siempre disponible para tests y CI |
| `claude` | `shutil.which("claude")` | Aliases estables `sonnet`, `opus`, `haiku`, `fable`; admite id manual | Se informa que el CLI no está en `PATH`; no se inventa disponibilidad de ejecución |
| `codex` | `shutil.which("codex")` | Ejecuta `codex debug models`, lee JSON y descarta modelos ocultos | Catálogo vacío o diagnóstico seguro; se puede escribir un id manual |
| `opencode` | `shutil.which("opencode")` | Ejecuta `opencode models --pure` y acepta líneas `provider/model` | Diagnóstico seguro; se habilita un identificador manual si no hay catálogo |
| `ollama` | Consulta `http://localhost:11434/api/tags` | Tags instalados devueltos por el servicio local | El selector queda bloqueado hasta iniciar Ollama y tener al menos un tag |

Puedes comprobar exactamente la misma superficie desde una terminal (en el
mismo entorno desde el que arrancaste la API):

```bash
command -v claude   # ruta del CLI, si está instalado
command -v codex
command -v opencode

codex debug models              # catálogo JSON que consume Agora
opencode models --pure          # líneas provider/model que consume Agora
curl -sS http://localhost:11434/api/tags  # tags locales de Ollama

curl -sS 'http://127.0.0.1:8000/llm/models?provider=codex' | python -m json.tool
```

`command -v` y los comandos de catálogo sólo verifican disponibilidad y
modelos visibles; no leen archivos de credenciales. La autenticación sigue
siendo responsabilidad del CLI o servicio que el desarrollador ya usa.

El flujo completo es:

```mermaid
sequenceDiagram
    participant B as Navegador
    participant A as FastAPI
    participant P as PATH / servicio local
    participant C as CLI o API del proveedor

    B->>A: GET /llm/models?provider=codex
    A->>P: localizar binario con shutil.which
    P-->>A: ruta o no disponible
    A->>C: codex debug models (timeout 8s)
    C-->>A: JSON visible del catálogo
    A-->>B: available, models, source, message
    B->>A: POST /matches con provider + model
    A->>A: validar catálogo y reglas antes de iniciar
```

Hay dos diferencias importantes entre proveedores:

- Claude Code no ofrece un listado estable de modelos para este adaptador. Por
  eso se comprueba el binario y se publican aliases conocidos, manteniendo un
  campo manual para un nombre completo.
- Ollama sí expone los modelos instalados. Truco Agora vuelve a comprobar ese
  catálogo al crear la partida y rechaza un tag ausente, un servicio apagado o
  un modelo vacío antes de iniciar el hilo de juego.

Si la consulta del catálogo falla, la UI puede mostrar opciones conocidas para
no romper la configuración, pero la creación y la ejecución siguen dependiendo
de que el proveedor real esté instalado y autenticado. Esta separación evita
confundir una sugerencia visual con una capacidad realmente disponible.

### Decisiones, parseo y fallback

La UI sólo selecciona proveedor y modelo. El backend construye un prompt con
las opciones legales que ya produjo el motor y los adaptadores piden una única
opción. Si la respuesta contiene ANSI, `<think>`, JSON o texto adicional, se
normaliza y se intenta reparar una vez con `{"choice":"OPCION"}`. Si continúa
siendo ambigua, hay timeout o el proceso no existe, se aplica un fallback legal
reproducible mediante hash estable del contexto y de las opciones ordenadas.

```mermaid
flowchart TD
    S[Estado legal del motor] --> Q[Opciones acotadas]
    Q --> L[CLI o Ollama decide]
    L --> V{Respuesta inequívoca}
    V -- sí --> D[Decisión del modelo]
    V -- no --> R[Un intento de reparación JSON]
    R --> V2{¿Parseable?}
    V2 -- sí --> D2[Decisión reparada]
    V2 -- no --> F[Fallback legal estable]
    L -. timeout / proveedor ausente .-> F
```

La mesa identifica la procedencia como `model`, `repaired` o `fallback`, junto
con un motivo público como `provider-timeout`, `provider-unavailable` o
`invalid-response`. Nunca expone prompts, respuestas privadas, claves ni el
razonamiento interno del proveedor. El motor determinista sigue siendo la
referencia para validar reglas y para pruebas reproducibles.

La CLI acepta valores globales por argumento o entorno:

```bash
TRUCO_ENGINE=deterministic \
TRUCO_LLM_PROVIDER=mock \
python -m truco.cli --mode 1v1 --target 15
```

```bash
python -m truco.cli \
  --mode 2v2 \
  --target 30 \
  --engine llm \
  --llm-provider ollama \
  --llm-model llama3
```

## Modos de juego

### Humanos y agentes

El lobby permite combinar asientos humanos y agénticos. Los equipos alternan
por posición: los asientos pares pertenecen al primer equipo y los impares al
segundo. En 2v2 se habilitan las señas efímeras entre compañeros.

### Jugar a distancia

<p align="center">
  <img src="docs/images/juego-remoto-movil.png" width="100%" alt="Tres pantallas de celular: el diálogo 'Invitá a jugar' con código QR, link y asientos libres u ocupados; la pantalla 'Elegí tu asiento' con el asiento ya tomado deshabilitado; y la mesa con una carta elegida y el botón 'Jugar 1 de Basto'." />
</p>

Dos o más personas pueden jugar desde dispositivos distintos:

1. Quien crea la partida deja dos (o cuatro) asientos humanos.
2. En la mesa, el panel de cada jugador que falta dice **Ausente** y tiene el
   botón **✉ Invitar con QR o link**: aparece un QR, el link para copiar o
   compartir y el estado de cada asiento.
3. La otra persona escanea el QR y elige un asiento libre. Su panel pasa a
   **Presente**.
4. La partida **no reparte hasta que están todos**: mientras tanto la mesa
   muestra «Esperando a …». Ni los humanos ni los agentes pueden jugar antes.

Al elegir un asiento, el servidor entrega un token secreto que queda en ese
navegador. Sin ese token nadie puede ver esa mano ni jugar por ese asiento:
otro dispositivo lo ve como **ocupado**. En el celular las cartas se juegan en
dos toques (elegir y confirmar) para evitar jugadas accidentales.

### Arena de agentes

<p align="center">
  <a href="docs/media/truco-llama-vs-mistral.mp4"><img src="docs/images/agent-arena-match-evolution.png" width="100%" alt="Modo espectador de una partida entre dos modelos locales de Ollama: La Táctica (Llama 3.1 8B, picardía cautelosa) contra El Farol (Mistral 7B, picardía mentirosa). Se ven el marcador de cerillos, las manos visibles de ambos agentes, la mesa y la conversación con los cantos: envido, real envido, quiero, truco y no quiero." /></a>
</p>

<p align="center"><sub>Llama 3.1 8B contra Mistral 7B, los dos en Ollama local. <a href="docs/media/truco-llama-vs-mistral.mp4">▶ Ver la partida en video (57 s)</a>: es una partida real, solo se aceleraron las esperas entre jugadas.</sub></p>

Cuando todos los asientos son agentes puede activarse el modo espectador paso a
paso. El espectador no ocupa un asiento y puede:

- avanzar una decisión por vez;
- activar autoplay y controlar su velocidad;
- ver las manos de los agentes;
- seguir el agente, proveedor y modelo reales de cada asiento;
- inspeccionar cantos, respuestas, cartas y evolución del marcador.

### Caso observado: cuando dos agentes pueden farolear

Una corrida experimental terminó **13 a 5**. Los dos jugadores usaron la misma
picardía, `mentiroso`, pero no con el mismo resultado:

| Asiento | Runtime y modelo | Picardía |
|---|---|---|
| Androide-3 | OpenCode con `mimo-v2.5-free` | Mentiroso |
| Bot Basto | Ollama con `deepseek-r1:1.5b` | Mentiroso |

Las capturas de esta portada ilustran otra corrida de la misma clase de
experimento —Androide-3 frente a RoboTruco— y no se presentan como evidencia
visual del resultado final 13–5.

La diferencia no apareció solamente en las cartas. Se hizo visible al decidir
cuándo cantar Envido, aceptar un Truco, escalar a Real Envido o sostener una
amenaza con una mano débil. El perfil de picardía define una **intención
estratégica**, pero cada modelo la interpreta de manera distinta.

- `cauteloso`: farolea solo en situaciones puntuales;
- `equilibrado`: combina evidencia, presión y engaño;
- `mentiroso`: farolea con mayor frecuencia y acepta más riesgo.

Esto no habilita al agente a cambiar las reglas. En una evaluación con motor
determinista, el LLM elige la estrategia entre acciones legales y el motor
calcula tantos, valida cartas, controla cantos y resuelve bazas. El agente puede
mentir sobre la fuerza que aparenta tener; no puede falsificar el valor real de
su Envido.

> [!NOTE]
> Una partida 13–5 no permite declarar un modelo universalmente superior. Es una
> observación que propone una hipótesis. Un benchmark serio necesita múltiples
> partidas, semillas controladas y métricas sobre faroles, escaladas, retiros,
> riesgo asumido y puntos obtenidos.

El historial visible convierte cada canto en parte del estado observable. Es
posible reconstruir quién dijo `Envido`, `Quiero`, `Truco`, `Real Envido` o
`No quiero`, relacionarlo con el marcador y distinguir estilos como:

- faroles previsibles o patrones repetidos;
- apuestas que ignoran el marcador;
- riesgo ajustado a ser mano o pie;
- presión sostenida frente al historial del rival;
- capacidad de abandonar un engaño a tiempo.

Así, Truco Agora permite evaluar algo diferente de la exactitud textual: cómo un
agente persuade, presiona, desconfía y engaña dentro de un entorno controlado.

```mermaid
stateDiagram-v2
    [*] --> Lobby
    Lobby --> EnEspera: crear partida
    EnEspera --> EnJuego: asientos listos
    EnJuego --> EsperandoHumano: decisión web
    EnJuego --> EsperandoAgente: decisión LLM
    EsperandoHumano --> EnJuego: acción válida
    EsperandoAgente --> EnJuego: decisión o fallback
    EnJuego --> Pausada: siguiente paso pendiente
    Pausada --> EnJuego: manual o autoplay
    EnJuego --> Recuperando: error transitorio
    Recuperando --> EnJuego: reintento exitoso
    EnJuego --> Finalizada: puntaje objetivo
    Finalizada --> Lobby: revancha
```

## API

FastAPI publica documentación interactiva en
`http://127.0.0.1:8000/docs` mientras el backend está activo.

| Método | Ruta | Propósito |
|---|---|---|
| `GET` | `/llm/models?provider=...` | Descubrir disponibilidad y modelos del proveedor |
| `POST` | `/matches` | Crear una partida 1v1 o 2v2 |
| `GET` | `/matches/{id}/state` | Obtener el estado visible de un jugador o espectador |
| `POST` | `/matches/{id}/seats/{jugador}/claim` | Reservar un asiento humano para este dispositivo; devuelve el token |
| `POST` | `/matches/{id}/actions` | Jugar una carta, cantar, responder o irse al mazo |
| `POST` | `/matches/{id}/advice` | Pedir una sugerencia al asesor LLM para la decisión vigente |
| `POST` | `/matches/{id}/step` | Liberar la siguiente decisión en modo paso a paso |
| `POST` | `/matches/{id}/senas` | Enviar una seña al compañero en 2v2 |
| `GET` | `/matches/{id}/diagnostics` | Consultar progreso y bloqueos sin revelar datos privados |

Cuando un asiento está reservado, ver su mano (`GET /state?player=...`),
jugar, pedir consejo o enviar señas exige el encabezado `X-Seat-Token`; sin él
la API responde `403`. Un asiento libre sigue abierto, como antes.

Ejemplo mínimo con dos agentes mock y motor determinista:

```bash
curl -sS -X POST http://127.0.0.1:8000/matches \
  -H 'Content-Type: application/json' \
  -d '{
    "mode": "1v1",
    "target_score": 15,
    "engine": "deterministic",
    "players": [
      {"name": "La Táctica", "kind": "agent", "provider": "mock"},
      {"name": "El Farol", "kind": "agent", "provider": "mock"}
    ],
    "step_mode": true
  }'
```

El contrato completo y los códigos de error están en
[docs/api-spec.md](docs/api-spec.md).

## Observabilidad

La API emite eventos estructurados para requests, sesiones, manos, fases,
decisiones, proveedores, fallbacks y recuperación. No registra prompts,
credenciales, cuerpos HTTP ni cartas privadas.

Los polls exitosos de `/state` se deduplican y el access log redundante de
Uvicorn está desactivado en desarrollo. Los cambios de snapshot, requests
lentos y errores siguen quedando registrados con `X-Request-ID`.

| Variable | Default | Descripción |
|---|---|---|
| `TRUCO_LOG_LEVEL` | `DEBUG` | `DEBUG`, `INFO`, `WARNING` o `ERROR` |
| `TRUCO_LOG_FILE` | `logs/truco-backend-debug.log` | Archivo rotativo de 5 MiB y tres respaldos; vacío lo desactiva |
| `TRUCO_API_TARGET` | `http://127.0.0.1:8000` | Backend usado por el supervisor y el proxy de Vite |

```bash
TRUCO_LOG_LEVEL=INFO \
TRUCO_LOG_FILE=./logs/truco.log \
cd webapp && npm run dev
```

Cada respuesta HTTP incluye `X-Request-ID`; también puede enviarlo el cliente
para correlacionar su request con los logs. Para investigar una espera:

```bash
curl -sS http://127.0.0.1:8000/matches/MATCH_ID/diagnostics
tail -f logs/truco-backend-debug.log
```

Más detalles: [especificación](docs/backend-observability-spec.md) e
[informe de verificación](docs/backend-observability-test-report.md).

## Pruebas y calidad

```bash
# Backend
source .venv/bin/activate
python -m pytest -q

# Frontend
cd webapp
npm test
npm run lint
npm run build

# Integración real Vite + Uvicorn
npm run e2e
```

La suite no requiere un proveedor LLM real: los adaptadores y decisiones se
prueban con dobles controlados. `npm run e2e` sí abre un puerto local temporal
y recorre una partida completa contra Uvicorn.

## Desarrollo gobernado con Agora

El directorio `.agora/` no es documentación decorativa: contiene el estado
operativo y auditable del ciclo de desarrollo. Allí viven actores humanos y AI,
Method Packs, swarms, work items, handoffs, criterios, artefactos, evidencia y
aprobaciones.

```mermaid
flowchart LR
    O[Objetivo] --> W[Work item]
    W --> S[Especificación]
    S --> P[Plan]
    P --> I[Implementación]
    I --> T[Pruebas y evidencia]
    T --> A[Aprobación humana]
    A --> C[Commit / PR]
    G[Roles + Method Pack + gates] -. restringen .-> W
    G -. restringen .-> I
    G -. restringen .-> A
```

Con Agora instalado, desde la raíz:

```bash
agora doctor
agora status
agora next
agora validate
```

- `status` resume el estado del proyecto y los trabajos que requieren atención.
- `next` muestra la próxima acción permitida y el actor responsable.
- `validate` comprueba la consistencia de los registros persistidos.
- Los commits deben seguir [Conventional Commits](https://www.conventionalcommits.org/).

## Estructura del repositorio

```text
.
├── .agora/             Estado gobernado: actores, swarms, work y evidencia
├── docs/               Especificaciones y reportes de verificación
├── benchmarks/         Pilotos de decisión y partidas para comparar modelos
├── truco/              Dominio, motores, controladores, API, persistencia y proveedores LLM
│   └── tests/          Tests del backend y las reglas
├── webapp/             React, Vite, Tailwind y pruebas de interfaz
│   ├── src/
│   └── tests/
├── spec.md             Especificación base del motor
└── test-report.txt     Evidencia histórica de la suite inicial
```

## Documentación técnica

- [Reglas completas v2](docs/reglas-v2.md)
- [API REST](docs/api-spec.md)
- [Webapp](docs/webapp-spec.md)
- [Motor arbitrado por LLM](docs/llm-engine.md)
- [Proveedores LLM](docs/llm-providers.md)
- [Autoplay de agentes](docs/llm-autoplay.md)
- [Modo espectador paso a paso](docs/step-mode.md)
- [Configuración de proveedores en la UI](docs/config-ui.md)
- [Observabilidad del backend](docs/backend-observability-spec.md)
- [Diseño visual](webapp/DESIGN.md)

## Límites actuales

- Sin `TRUCO_DB_PATH` las partidas viven en memoria y se pierden al reiniciar.
  Con la variable se guardan en SQLite, pero una mano interrumpida por un
  reinicio se vuelve a repartir: el tanteador y el historial se conservan.
- No hay cuentas de usuario: el asiento queda atado al navegador que lo
  reservó. Si se borran sus datos, ese asiento no se puede recuperar.
- La sincronización web usa polling; no hay WebSocket ni SSE.
- El arbitraje LLM puede producir decisiones incorrectas aunque la respuesta sea
  sintácticamente válida. Use el motor determinista como referencia.
- Los CLIs de proveedores deben estar instalados y autenticados por fuera del
  proyecto; Truco Agora no almacena sus credenciales.

## Fuente del reglamento

La especificación base partió del
[reglamento de Truco Argentino](https://trucogame.com/pages/reglamento-de-truco-argentino)
y las ampliaciones v2 contrastan variantes oficiales citadas en
[docs/reglas-v2.md](docs/reglas-v2.md).

## Licencia y autoría

Este proyecto fue desarrollado por [Modern Ash](https://modern-ash.com/) y se distribuye bajo la
[Apache License 2.0](LICENSE), una licencia open source. Agora Core y Agora Studio, que forman
parte del mismo ecosistema, utilizan la misma licencia.
