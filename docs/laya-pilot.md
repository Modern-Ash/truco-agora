# Piloto de Laya para decisiones de jugadores de Truco

## Alcance

Laya se evalúa como selector de una opción legal para `LLMController`, no como
árbitro de reglas ni como mecanismo de coordinación de turnos. El adaptador
experimental está en `truco/laya_provider.py` y no está registrado como
proveedor de partidas públicas.

## Dataset reproducible

`benchmarks/decision_pilot.py` juega partidas simuladas con semillas fijas y
registra los prompts visibles y las opciones legales que entrega el motor. No
incluye manos ocultas de rivales. Selecciona 200 casos entre 200 semillas para
evitar que los primeros finales rápidos dominen la muestra. Con el prompt
actual cubre 105 semillas, 58 elecciones de carta, 73 respuestas, 59
decisiones de acción y 10 declaraciones de flor.

```bash
.venv/bin/python benchmarks/decision_pilot.py generate \
  --output /tmp/truco-laya-cases.jsonl
.venv/bin/python benchmarks/decision_pilot.py evaluate \
  --input /tmp/truco-laya-cases.jsonl --provider mock
```

El baseline `mock` comprueba el contrato técnico: 200/200 opciones legales y
ningún fallback. Su latencia corresponde a un hash local, así que no sirve
como comparación de velocidad ni de calidad contra un modelo.

## Adaptador Laya

`LayaDecisionClient.decide(prompt, options)` envía una pregunta de tipo
`choice` con las opciones legales. Para opciones de carta numeradas añade la
descripción de la carta al criterio. Si Laya devuelve `route=review` o una
opción inválida, usa el fallback legal reproducible y registra el motivo. La
dependencia de Laya se importa solo al instanciar el adaptador real; las
pruebas usan un agente inyectado y no descargan modelos. La medición real fija
`convaiinnovations/laya-multilingual` porque los prompts están en español.
Para una copia local del checkpoint se puede definir `TRUCO_LAYA_MODEL_PATH`.

Para medirlo en un entorno aislado con Laya instalado:

```bash
python benchmarks/decision_pilot.py evaluate \
  --input /tmp/truco-laya-cases.jsonl --provider laya \
  --limit 5 --output /tmp/truco-laya-smoke.json
python benchmarks/decision_pilot.py evaluate \
  --input /tmp/truco-laya-cases.jsonl --provider laya \
  --output /tmp/truco-laya-decisions.json
python benchmarks/match_pilot.py --provider laya --opponent mock \
  --seeds 10 --output /tmp/truco-laya-matches.json
```

`match_pilot.py` juega dos partidas por semilla e intercambia asientos para
medir tasa de victorias, opciones inválidas, fallbacks y latencia. El control
`mock` contra sí mismo produjo 10 victorias en 20 partidas, 264 decisiones
propias y ninguna opción inválida; esto valida el emparejamiento, no la fuerza
de Laya.

### Modelo y entorno local (2026-11-28)

Se instalaron `laya==0.5.6` y `torch==2.14.1+cpu` en
`/tmp/truco-laya-venv`, fuera del entorno de producción. Hugging Face
descargaba el checkpoint demasiado lento en este host. Se obtuvo el
checkpoint `convaiinnovations/laya-multilingual` desde el [espejo ModelScope
documentado por Laya](https://github.com/NandhaKishorM/laya/blob/main/docs/docker.md#models-from-modelscope)
y se cargó desde `/tmp/truco-laya-model` con `TRUCO_LAYA_MODEL_PATH` y
`HF_HUB_OFFLINE=1`. Los pesos tienen el tamaño esperado de 643.835.514 bytes
y SHA-256 `9d628fd971b700382ac6f65920a86f149777b2e748e0c955fb3b19695aa8f204`,
igual al publicado por el espejo.

### Correcciones encontradas por el piloto

`Player.visible_state` informaba 0 como puntaje rival a los jugadores del
primer equipo. Se corrigió para leer el puntaje del equipo contrario. Además,
`LLMController` ofrecía “jugar” cuando la flor era obligatoria: el motor
ignoraba esa elección y cantaba flor. En una prueba intermedia, Laya eligió
“irse al mazo” en 11/11 estados de flor cuando esa opción también se ofrecía.
El controlador ahora ofrece solo “flor” en ese estado. El dataset y las
mediciones anteriores a ambas correcciones se descartan para comparar
estrategia, incluidas las 15/20 victorias contra `mock` y las 4/6 victorias
contra Codex en cierres desde 10 puntos.

### Resultados con marcador y flor corregidos

Se regeneraron 200 estados con el motor y controlador corregidos, antes de
añadir mano, objetivo y tanto al prompt. Laya
devolvió 200/200 opciones legales, sin fallbacks; p50/p95 fueron 172/235 ms
en esa ejecución local. La latencia varió entre corridas del mismo host, por
lo que se informa junto con el tamaño de muestra y el entorno.

El lobby usa Codex como proveedor LLM predeterminado. Para compararlo, se
ejecutaron los primeros 20 estados de ese dataset final con ambos
proveedores. Codex necesitó acceso a su configuración local: dentro del
sandbox devolvía código 1 por no poder escribir su estado.

| Proveedor | Estados | Inválidas | Fallbacks | Latencia p50 / p95 |
| --- | ---: | ---: | ---: | ---: |
| Laya multilingüe, CPU local | 20 | 0 | 0 | 202 / 271 ms |
| Codex CLI, modelo predeterminado | 20 | 0 | 0 | 7.517 / 8.678 ms |

Coincidieron en 8/20 decisiones. Esa coincidencia no establece cuál jugó
mejor. El registro por decisión está disponible con `--include-decisions`
en el comando `evaluate`.

En esos 200 estados, Laya cantó envido 25 veces y truco 18 en 47
decisiones de acción; eligió jugar 4 veces y nunca irse al mazo. En 81
respuestas eligió falta envido 25 veces. La muestra proviene de partidas
generadas por el control determinista y está estratificada, por lo que esas
frecuencias describen este dataset, no el juego en producción. El patrón de
apuestas merece evaluación táctica antes de integrar Laya.

### Contexto visible y sondas tácticas

El prompt ahora informa si el equipo es mano y el objetivo de 15 o 30 puntos.
En decisiones de envido también informa el tanto calculado con las propias
cartas, incluidas las ya jugadas; se omite en decisiones de carta o truco.
Esto agrega contexto estratégico sin revelar cartas ocultas. En los 200
estados generados con este prompt, Laya devolvió 200/200 opciones legales,
sin fallbacks, con p50/p95 de 188/259 ms en CPU local.

Una ablación pareada quitó solo las líneas nuevas del mismo dataset
(`--context legacy`). Las elecciones coincidieron en 179/200 casos. Con
contexto completo Laya respondió `no_quiero` 8 veces en 73 respuestas;
sin él, 3 veces. Esto demuestra sensibilidad al contexto, no que los cinco
rechazos adicionales fueran correctos. En las 59 decisiones de acción eligió
24 envidos, 24 trucos y 11 jugadas de carta, exactamente igual en ambas
variantes. El sesgo a cantar persiste.

`benchmarks/tactical_probes.py` genera nueve estados con expectativa y
justificación. Seis son casos de regla o resultado garantizado: tres faltas
envido con 33 y equipo mano, dos vale cuatro con los dos anchos en 1v1 y una
flor obligatoria. Tres son heurísticas de conservar cartas: jugar la menor
que gana o la menor cuando ninguna puede ganar. Esas tres no constituyen un
árbitro absoluto de estrategia, porque señales y faroles pueden justificar
otra elección.

| Proveedor | Casos garantizados | Heurísticas de carta | Fallbacks | p50 |
| --- | ---: | ---: | ---: | ---: |
| Laya multilingüe, CPU local, prompt actual | 6/6 | 2/3 | 0 | 184 ms |
| Codex CLI, prompt previo al filtro de envido | 6/6 | 0/3 | 0 | 7.649 ms |

```bash
TRUCO_LAYA_MODEL_PATH=/tmp/truco-laya-model HF_HUB_OFFLINE=1 \
  /tmp/truco-laya-venv/bin/python benchmarks/tactical_probes.py \
  --provider laya --output /tmp/truco-laya-tactical.json
.venv/bin/python benchmarks/tactical_probes.py \
  --provider codex --output /tmp/truco-codex-tactical.json
```

La fila Codex es histórica: no se volvió a ejecutar con el filtro de envido,
así que no es una comparación pareada del prompt actual. Estas sondas no
bastan para aprobar integración pública. Faltan casos
anotados por jugadores expertos y partidas completas desde 0 con el prompt
actual. El sesgo a cantar requiere atención específica.

### Comparación preliminar descartada

Se intentaron seis partidas completas desde 0 puntos, pero el CLI seguía
tomando decisiones después de 25 minutos; la corrida se detuvo sin resumen.
Los seis cierres a 15 puntos desde 10 se completaron antes de corregir el
marcador visible y la flor, por lo que no se usan para decidir la integración.

Con marcador y flor corregidos y el contexto nuevo todavía sin filtrar por
tipo de decisión, se repitieron tres semillas con asientos intercambiados,
partiendo de 10 puntos por equipo. Laya ganó 3/6 cierres ante Codex, sin
opciones inválidas ni fallbacks en 33 decisiones. Es una muestra pequeña,
además anterior al filtro final del tanto de envido. Las partidas completas
desde 0 y la evaluación de jugadas anotadas siguen pendientes.

## Criterios antes de una integración pública

1. Comparar Laya con el proveedor actual sobre los mismos 200 estados:
   opciones inválidas, abstenciones/fallbacks, p50 y p95 de latencia.
2. Medir calidad en partidas completas con semillas emparejadas y asientos
   intercambiados. La coincidencia con el baseline hash no mide estrategia.
3. Validar flor, envido, truco y farol en estados anotados por un árbitro o
   mediante resultados de partidas. No usar confianza sin calibración con
   datos de Truco.
4. Registrar un proveedor opcional solo si mejora las métricas acordadas sin
   alterar el motor ni las garantías de turnos.

`laya` está publicado bajo Apache-2.0; el aprendizaje continuo de
`vegaml-learn` tiene una licencia separada no comercial. Este piloto usa solo
las decisiones tipadas del paquete principal.
