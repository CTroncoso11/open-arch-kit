# open-arch-kit — guía de specs

Un **diagrama** es un objeto JSON con `type`. También se puede escribir en el lenguaje de texto **.oak** (más corto, ver `docs/DSL.md`) o importar desde Mermaid (`.mmd`), D2 (`.d2`) o Structurizr (`.dsl`). El estilo es fijo: el de un informe de arquitectura.

## Reglas de estilo (no negociables)

- Sobrio: tinta casi negra, marrón y neutros cálidos, acento naranja. **Amarillo oscuro solo para lo propuesto** (`prop`). **Rojo carmesí solo para riesgos** (`risk`).
- Flechas de arquitectura: apuntan en el **sentido en que viaja el dato**. Quién inicia la conexión va en la etiqueta ("pull · inicia Core").
- Etiquetas cortas: protocolo · puerto · verbo. Máximo ~40 caracteres; se cortan en líneas solas a 150 px.
- No inventar datos. Lo estimado o propuesto se marca con `status: "prop"` o `variant: "prop"`.
- La leyenda se arma sola con los tipos de línea y caja usados (`legend: false` la oculta).

## Campos comunes de todo diagrama

| Campo | Tipo | Uso |
|---|---|---|
| `type` | `flow`, `architecture`, `gantt`, `sequence`, `er`, `class`, `state`, `mindmap`, `gitgraph`, `chart`, `sankey`, `topic`, `wireframe` | obligatorio |
| `kicker` | string | texto pequeño naranja sobre el título ("04 · Despliegue") |
| `title` | string | título |
| `lead` | string | bajada de 1–2 frases |
| `direction` | `"right"` \| `"down"` | sentido del layout (default `right`) |
| `aspect` | número | relación ancho/alto deseada. Corta filas largas en varias (flujos y arquitecturas sin zonas). Para una pantalla ancha usa 2–2.5 |
| `legend` | boolean | default `true` |
| `format`, `colors`, `styles` | número, objeto, objeto | colores y estilos con nombre (ver **Estilos y colores con nombre**) |
| `motions`, `packets`, `icons` | objetos | animaciones, paquetes e iconos propios (ver **Animación**) |
| `animate` | objeto | los pasos de la reproducción y lo que pasa en cada uno (ver **Animación**) |
| `datasets`, `bodies` | objetos | tablas de datos y textos de mensajes; con `"format": 3` (ver **Datos, cuerpos y vistas (format 3)**) |
| `scenarios`, `taps`, `traces`, `heat` | lista, lista, lista, objeto | casos, toques, trazas y mapa de calor; con `"format": 3` (ver **Datos, cuerpos y vistas (format 3)**) |
| `values`, `templates`, `transitions`, `effects`, `packages` | objetos | constantes, plantillas, entradas propias, efectos y paquetes de estilos; con `"format": 4` (ver **Reutilizar y compartir (format 4)**) |
| `shapes` | lista | formas libres dibujadas encima del diagrama (ver abajo) |
| `comments` | lista | notas fijadas para el panel; **nunca** se exportan (ver abajo) |
| `positions` | objeto | flow, architecture, er, class, state: esquina de cada caja que se movió en el panel, `{ "api": { "x": 120, "y": 40 } }`. `"locked": true` la bloquea: no se mueve al arrastrar, alinear, distribuir ni al reordenar automáticamente (panel: «Bloquear posición») |

Ids: solo letras, números, `_ . -`.

### Colores libres de los nodos (`fill`, `stroke`)

Los nodos de flow, architecture y state, las entidades de er y las clases de class aceptan `fill` (relleno) y `stroke` (borde) con un color libre `#rrggbb` (6 dígitos). Pisan el aspecto del tipo, la variante y el estado. Sobre un relleno oscuro el texto pasa a blanco solo. Úsalos con mesura: las reglas de estilo siguen valiendo (ámbar = propuesto, rojo = riesgo). Con `"format": 2` aceptan también la paleta (`teal`, `green`, `amber`, `red`, `gray`, `blue`) y el nombre de un color del archivo. Otro valor es un error de validación.

**Transparencia.** `fill`, `fillTo` y `stroke` aceptan también `#rgb`, `#rgba` y `#rrggbbaa`: el par final va de `00` (no se ve) a `ff` (sólido). `color`, `textColor` y `shadowColor` son sólidos; para todo un elemento usa `opacity`.

```json
{
  "type": "flow", "format": 2,
  "colors": { "velo": "#2f6db533" },
  "nodes": [ { "id": "api", "label": "API", "fill": "velo", "stroke": "#2f6db580" }, { "id": "db", "label": "Pedidos", "fill": "#e0f2fe80" } ],
  "edges": [ { "from": "api", "to": "db" } ]
}
```

`{ "id": "api", "title": "Core API", "fill": "#e0f2fe", "stroke": "#2f6db5" }`

En er y class, `fill` pinta la cabecera (el título pasa a blanco u oscuro según el fondo) y `stroke` el marco.

### Borde, degradado y opacidad de los nodos

Necesitan `"format": 2` en la raíz. Valen en los mismos nodos que `fill` y `stroke`.

| Campo | Valores |
|---|---|
| `line` | `solid`, `dashed`, `dotted`: la línea del borde |
| `dash` | `[raya, hueco, …]`: de 2 a 6 números de 0.5 a 64 píxeles; gana a `line` cuando están juntos |
| `weight` | `thin` (1), `normal` (1.25), `thick` (2.4) o un número de 0.5 a 24: el ancho del borde |
| `radius` | de 0 a 64 píxeles: las esquinas de las cajas rectangulares; las demás siluetas lo ignoran |
| `fillTo` | un color: el segundo de un degradado que empieza en `fill` o, sin él, en el color normal de la caja |
| `fillAngle` | de 0 a 360: la dirección del degradado. 90, de arriba abajo, por defecto |
| `opacity` | de 0 a 1: todo el elemento |
| `motion` | `none` o el nombre de una animación del archivo, que se repite siempre (ver **Animación**) |

`{ "id": "api", "title": "Core API", "fill": "#fff6ef", "fillTo": "#ffdcc7", "fillAngle": 120, "radius": 16, "dash": [8, 4] }`

### Estilos y colores con nombre (`format`, `colors`, `styles`, `class`)

Cuando dos o más elementos llevan el mismo aspecto, defínelo una vez y dale su `class` a cada uno. Un aspecto que se usa una sola vez va en el propio elemento.

```json
{
  "type": "flow", "format": 2,
  "colors": { "marca": "#c33c00" },
  "styles": {
    "node": { "order": 1, "shadow": "soft" },
    ".critico": { "order": 2, "fill": "#fde8e8", "stroke": "marca", "weight": 2.5 },
    ".pago": { "order": 3, "color": "marca", "weight": 3.5 }
  },
  "nodes": [ { "id": "cobrar", "label": "Cobrar", "class": "critico" }, { "id": "guardar", "label": "Guardar", "class": ["critico"] } ],
  "edges": [ { "from": "cobrar", "to": "guardar", "class": "pago" } ]
}
```

- `format`: `2`, `3`, `4`, `5` o `6`, en la raíz. `6` trae todo lo de `5` y deja poner partes y puertos en una plantilla (ver **Elementos (format 6)**). `5` trae todo lo de `4` y viste cada pieza, las zonas y la página. `2` trae esta sección y **Animación**; `3` trae todo lo de `2` y, además, datos, cuerpos, escenarios, `on tap`, trazas, heat, tablas vivas, medidores, gráficos con datos, acciones nuevas, `sankey` y `topic` (ver **Datos, cuerpos y vistas (format 3)**). `4` agrega constantes, plantillas, transiciones, efectos y paquetes (ver **Reutilizar y compartir (format 4)**). Sin él, usar algo de esto es un error que dice qué escribir. Los comandos lo agregan solos.
- `colors`: nombre → `#rrggbb` (o con transparencia, `#rrggbbaa`, para fondos y bordes). Sirve en `fill`, `fillTo`, `stroke`, `color`, `textColor` y `shadowColor`, también dentro de una animación, un paquete o una acción.
- `styles`: `node`, `edge` y `shape` son el aspecto de todas las cajas, conexiones y formas libres; `.nombre` es un estilo para usar con `class` (sin el punto). `order` es un entero obligatorio: entre dos clases gana la de mayor `order`.
- Gana, de menos a más: el tema, el `kind` y el `status`; `node`, `edge` o `shape`; las clases, por su `order`; lo escrito en el elemento.
- Propiedades de caja: `fill`, `fillTo`, `fillAngle`, `stroke`, `radius`, `textColor`, `font`, `fontSize`, `align`, `valign`, `shadow`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`, `line`, `dash`, `weight`, `opacity`, `motion`. De conexión: `color`, `line`, `dash`, `weight`, `opacity`, `route`, `start`, `end`, `headSize`, `motion`, `speed`, `travel`, `carry`, `every` (en er y class, sin `line`, `dash`, `start` ni `end`). La tabla completa, los límites y qué hace un programa anterior con un archivo nuevo están en `docs/DSL.md`.
- Un nombre que no existe se ignora al dibujar, con un aviso. `validate` y guardar sí lo dan como error.
- En un documento de páginas, `format` va en la raíz. Los `colors`, `styles`, `motions`, `packets` e `icons` de la raíz valen en todas las páginas en línea; los de una página reemplazan enteros a los comunes del mismo nombre.

### Orden de apilado (`z`)

Los nodos (flow, architecture, state, er, class) y las formas libres aceptan `z`: un entero (de -1000000 a 1000000) que fija quién se pinta encima cuando se solapan. Por defecto es 0 y mayor = más al frente; nodos y formas libres comparten la misma pila. Las aristas y las zonas no cambian. En `.oak`: `a "A" [z: 2]`; con 0 no se escribe. Un valor no entero o fuera de rango es un error de validación. En MCP, la herramienta `order` cambia las capas sin que calcules `z`: `{ ids, to }` con `to` = `front` (al frente), `back` (al fondo), `forward` o `backward` (un nivel; exigen exactamente un id). Con varios ids en `front`/`back` conservan su orden relativo; solo escribe los `z` que cambian (el `0` se quita) y no escribe nada si ya están ahí. `style` también acepta `z`, pero `order` es mejor para ordenar.

`{ "id": "api", "title": "Core API", "z": 2 }`

### Todo se puede cambiar (`format 5`)

Con `"format": 5`, los 13 tipos de diagrama se visten por completo. Los comandos ponen el número solos.

- **La página**: `styles.page`, uno solo. `fill`, `fillTo` y `fillAngle` (fondo), `aura` y `auraTo` (dos luces suaves), `pattern` (`none`, `grid`, `dots`, `lines`, `cross`, `diagonal`) con `patternColor` y `patternSize` (6 a 200), `patternMotion` y `auraMotion` (`none`, `drift`, `pulse`: mueven el dibujo y las luces) con `speed`, `pad` (aire alrededor, 0 a 200), `textColor`, `subColor`, `font`, `accent` (color principal), `surface` y `stroke` (fondo y líneas suaves de las piezas) y `series` (hasta 8 colores).
- **Las zonas**: `styles.zone` llega a zonas, carriles, namespaces, estados compuestos, bloques de sequence, secciones de gantt y pantallas de wireframe.
- **Las piezas**: `styles.node` y `styles.edge` visten también las piezas y las líneas de sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey y topic.
- **La forma y la luz** de cajas, piezas y zonas: `figure` (`rect`, `pill`, `ellipse`, `cut`, `hexagon`, `slant`, `tag`, `ticket`, `diamond`), `glow` (0 a 40) y `glowColor`, y `subColor`. Solo cajas y piezas: `iconColor`, `iconFill`, `scale` (0.25 a 4), `rotate`, `shiftX` y `shiftY` (-4000 a 4000); sus conexiones las siguen. También `motion`: `none` o el nombre de una animación del archivo; las zonas también lo llevan. Solo zonas: `titleFill`, `titleCase` (`upper`, `plain`) y `titlePlace` (`inside`, `border`, `above`).
- **Las líneas**: `corner` (0 a 64), `glow`, `glowColor`, `labelFill`, `labelStroke`, `labelColor`, `labelFont` y `labelSize`.

Todas van en un estilo, en una clase o en el propio elemento; las de la página, solo en `styles.page`.

```json
{
  "type": "sequence",
  "format": 5,
  "styles": {
    "page": { "order": 1, "fill": "#05080f", "aura": "#0e749055", "pattern": "grid", "patternColor": "#67e8f90f", "pad": 40, "textColor": "#e6edf7", "font": "mono" },
    "node": { "order": 2, "fill": "#0a1a22", "stroke": "#22d3ee", "radius": 12, "glow": 6 },
    "edge": { "order": 3, "color": "#22d3ee", "labelColor": "#a5f3fc" }
  },
  "participants": [{ "id": "web", "label": "Web" }, { "id": "api", "label": "API", "figure": "hexagon" }],
  "steps": [{ "from": "web", "to": "api", "label": "Pide" }]
}
```

El comando `look_apply` pone un aspecto completo de una vez: `signal`, `blueprint`, `terminal`, `paper`, `pastel` o `ink`; `none` lo quita.

### Estilo del texto (`textColor`, `font`, `fontSize`, `align`, `valign`)

Todos opcionales; sin ellos el texto se ve como siempre. Valen en nodos de flow, architecture y state, entidades de er, clases de class y formas libres `rect`, `ellipse`, `diamond` y `text`. En una flecha libre solo cuentan `textColor`, `font` y `fontSize`.

| Campo | Valores |
|---|---|
| `textColor` | `teal`, `green`, `amber`, `red`, `gray`, `blue` o `#rrggbb` |
| `font` | `sans` (la del tema), `serif`, `mono`, `hand` (manuscrita). Usan fuentes del sistema, así que el SVG/PNG exportado se ve igual |
| `fontSize` | 8 a 48. Escala todo el texto del elemento y las cajas automáticas crecen |
| `align` | `left`, `center`, `right`: horizontal |
| `valign` | `top`, `middle`, `bottom`: vertical |

En er y class el estilo (y `align`/`valign`) afecta al título de la cabecera; las columnas y los miembros no cambian. En una cabecera ajustada al contenido, `valign` apenas se nota. El ícono de flow y architecture no se mueve: solo el texto.

`{ "id": "api", "title": "Core API", "textColor": "#7c3aed", "font": "serif", "fontSize": 16, "align": "right", "valign": "bottom" }`

### Sombra y giro (`shadow`, `rotate`)

Valen en nodos de flow, architecture y state, entidades de er, clases de class y formas libres (las flechas no los aceptan: es un error de validación). Sin ellos el dibujo queda como siempre.

| Campo | Valores |
|---|---|
| `shadow` | `none` quita también la sombra que pone el tema; `soft` suave; `deep` más grande; `hard` corrida y sin difuminar |
| `rotate` | grados en el sentido del reloj sobre el centro de la caja, de -360 a 360. En MCP, `rotate` guarda siempre un valor de 0 a 360 (sin incluirlo) y quita el campo si queda en 0; el resto del dibujo no se mueve y los nodos bloqueados no se giran |

Con `"format": 2`, la sombra se ajusta con estos campos. Sin `shadow` parten de `soft`; con `shadow: "none"` no hacen nada:

| Campo | Valores |
|---|---|
| `shadowColor` | un color |
| `shadowX`, `shadowY` | de -64 a 64 píxeles. Con los dos en 0 y un color queda un halo |
| `shadowBlur` | de 0 a 64 píxeles |
| `shadowOpacity` | de 0 a 1 |

La posición y el tamaño guardados son los de la caja sin girar, y la sombra cae siempre hacia el mismo lado aunque el elemento esté girado. Las zonas, los carriles y los namespaces no se giran; un estado compuesto admite `shadow`, pero su `rotate` no se dibuja.

`{ "id": "api", "title": "Core API", "shadow": "deep", "rotate": 30 }` · `{ "id": "api", "title": "Core API", "shadowColor": "#c33c00", "shadowX": 0, "shadowY": 0, "shadowBlur": 20 }`

### Formas libres (`shapes`)

Rectángulos, elipses, rombos, textos y flechas que se dibujan **encima** de cualquier tipo de diagrama, en todas las salidas (SVG, PNG, PDF, HTML). Sirven para marcar una zona ("revisar esto"), dejar una nota o señalar algo con una flecha. El dibujo crece solo para que quepan.

```json
"shapes": [
  { "id": "rev", "kind": "rect", "x": 618, "y": 238, "width": 472, "height": 80, "color": "amber", "group": "revision" },
  { "id": "nota", "kind": "text", "x": 1120, "y": 16, "width": 250, "text": "El ack va después del COMMIT.", "color": "gray", "fill": true },
  { "id": "a1", "kind": "arrow", "x": 1180, "y": 70, "x2": 1098, "y2": 138, "color": "red", "text": "ojo" }
]
```

| Campo | Uso |
|---|---|
| `id` | único entre las formas y distinto de los ids del diagrama |
| `kind` | `rect`, `ellipse`, `diamond`, `text`, `arrow`, `table`, `list`; también `triangle`, `right-triangle`, `pentagon`, `hexagon`, `octagon`, `star`, `cross`, `parallelogram`, `trapezoid`, `cloud`, `cylinder`, `cube`, `document`, `note`, `card`, `callout`, `callout-oval`, `callout-cloud`, `tape`, `heart`, `lightning`, `donut`, `no-symbol`, `frame`, `stick-figure`, `person`, `brace`, `bracket`, `swimlane`, `group-box`, `block-arrow`, `block-arrow-double`, `step`, `process-arrow`, `container`, `partial-rect`, `icon` (con `icon`) y, de UML, `subject`, `expansion-region`, `lifeline`, `activation`, `destroy`, `fragment`, `interaction-frame`, `gate`; con `"format": 3`, `chart` |
| `direction`, `sides`, `fixed` | `direction` (`right`, `left`, `up`, `down`) en las que apuntan a un lado; `sides` en `partial-rect`; `fixed` guarda la proporción |
| `x`, `y` | esquina superior izquierda (en `arrow`, el punto de inicio) |
| `width`, `height` | tamaño (> 0). Opcional: si falta, sale del texto |
| `x2`, `y2` | punto final de la flecha (obligatorio en `arrow`) |
| `from`, `to` | solo en `arrow`: id del elemento de donde sale y al que llega (un nodo, una zona, una tarea u otra forma). Ese extremo se pega al borde del elemento y lo sigue cuando se mueve; `x, y` y `x2, y2` quedan de respaldo. Al borrar el elemento se borra la flecha |
| `exit`, `enter` | solo en `arrow` pegada: lado del elemento por donde sale y entra (`top`, `right`, `bottom`, `left`); sin ellos se elige solo |
| `route` | solo en `arrow`: `ortho`, `curved` o `straight` (default) |
| `motion`, `speed`, `travel` | movimiento de la flecha (ver **Movimiento de las conexiones**). En las demás formas solo vale `motion`, con `none` o una animación del archivo |
| `line`, `weight` | línea del borde o de la flecha: `solid`, `dashed`, `dotted`; `thin` (1), `normal` (1.5), `thick` (2.5) o, con `"format": 2`, un número de 0.5 a 24. El ancho de una flecha solo cambia con `"format": 2` |
| `opacity`, `class`, `dash` | con `"format": 2`: opacidad de 0 a 1, estilos con nombre y rayas propias |
| `headSize` | solo en `arrow`, con `"format": 2`: de 0.5 a 4, multiplica la punta |
| `shadow`, `shadowColor`…, `rotate` | en todas menos `arrow`: sombra, su detalle y giro (ver **Sombra y giro**) |
| `text` | texto; se corta en líneas como las etiquetas |
| `color` | sin `color` toma el del tema (marrón); `teal`, `green`, `amber`, `red`, `gray`, `blue` — la paleta del tema; respeta las reglas de estilo (ámbar = propuesto, rojo = riesgo). También un color libre `#rrggbb` |
| `fill` | `true`: relleno suave del color. Default `false`: solo el borde |
| `group` | las formas con el mismo grupo se mueven juntas en el panel (Ctrl+G); un grupo puede ir dentro de otro (`"tarjeta/botones"`) y un doble clic entra en él para elegir una sola forma |
| `chart`, `data` | con `"format": 3`, forma `chart`: tipo de gráfico (`bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `donut`, `combo`, `scatter`, `radar`, `funnel`, `heatmap`) y consulta de datos `{ "from", "by"?, "sum"?, "count"?, "avg"?, "split"?, "x"?, "y"?, "color"?, "size"?, "max"?, "steps"?, "sort"?, "top"? }` (obligatorios); `text` es el título y `width`/`height` la caja. Sigue las filas del dataset en los pasos |
| `table`, `show`, `tableRows` | con `"format": 3`: tabla viva de un dataset en una forma libre (`tableRows` de 1 a 20; en `.oak` se escribe `rows: 3`) |

**Coordenadas:** las mismas del dibujo que usa `positions` (unidades del SVG, 1 = 1 px; el origen es la esquina del área del diagrama, sin el título). En los tipos sin `positions` (gantt, chart, mindmap…) son las coordenadas del SVG generado.

**Unir formas en el panel:** toda forma tiene los mismos controles que un nodo, en cualquier tipo de diagrama. Al pasar el mouse aparecen cuatro puntos: arrastra uno hasta otro elemento para unirlos. Al seleccionarla aparecen los «+»: eligen qué sigue y lo dejan conectado. Entre dos nodos se crea una conexión del diagrama; si uno es una forma libre, una flecha pegada a los dos. Al arrastrar, el destino se ilumina, muestra sus cuatro puntos y se ve la flecha exacta que va a quedar: suelta sobre un punto para fijar por qué lado entra, o en el centro para que se elija solo.

**Dibujar elementos:** en flow, architecture, er, class y state, las herramientas de la barra (rectángulo, elipse, rombo) crean el elemento del diagrama con ese aspecto cuando existe. Con Alt, o al encerrar otros elementos, dibujan una forma libre.

### Comentarios (`comments`)

Notas fijadas en el dibujo, con respuestas, para revisar en el panel. **No se dibujan** en ninguna exportación.

```json
"comments": [
  { "id": "c1", "x": 1080, "y": 240, "on": "history", "by": "Ana", "at": "2026-12-14T10:00:00Z",
    "text": "¿El histórico entra en esta fase?", "resolved": false,
    "replies": [ { "by": "Luis", "at": "2026-12-14T11:30:00Z", "text": "En la siguiente." } ] }
]
```

- `on`: id del elemento al que se pega (nodo, zona, tarea, forma…). Debe existir. Con `on`, el comentario se ubica en la esquina superior derecha de ese elemento; sin `on`, en `x`, `y`.
- `at`: fecha y hora ISO. `resolved` (default `false`) y `replies` (default `[]`) son opcionales.

### Conexiones (`edges`)

`{ "from": "a", "to": "b", "label": "TCP 5432 · TLS", "kind": "flow" }`

| `kind` | Dibujo | Uso |
|---|---|---|
| `flow` (default) | sólida, punta llena naranja | dato en un sentido |
| `both` | sólida, dos puntas | dato en ambos sentidos |
| `ret` | punteada gris, punta abierta | dependencia / retorno / logs |
| `prop` | punteada amarillo oscuro | conexión propuesta |
| `risk` | sólida roja | camino con riesgo |
| `sync` | sólida, punta llena | UML llamada síncrona |
| `async` | sólida, punta abierta | UML mensaje asíncrono |
| `plain` | línea sin punta | asociación |

El `kind` da el aspecto por defecto; estos campos opcionales lo pisan uno a uno. Sirven en `edges` de flow y architecture y en `transitions` de state; en `relations` de er y class, todos menos `line` y `dash`:

| Campo | Valores | Default |
|---|---|---|
| `route` | `ortho` (tramos rectos en ángulo), `curved` (curva suave), `straight` (línea recta entre los bordes) | `ortho` |
| `line` | `solid`, `dashed`, `dotted` | la del `kind` (`ret` y `prop` = guiones) |
| `dash` | `[raya, hueco, …]`: de 2 a 6 números de 0.5 a 64; gana a `line` cuando están juntos | |
| `weight` | `thin` (1), `normal` (1.4), `thick` (2.4) o un número de 0.5 a 24 | la del `kind`; la punta crece con el número |
| `color` | `teal`, `green`, `amber`, `red`, `gray`, `blue`, `#rrggbb` o un color del archivo | el del `kind`; la punta toma el mismo color |
| `start`, `end` | las puntas: `none`, `arrow`, `open`, `triangle`, `triangle-filled`, `diamond`, `diamond-filled`, `circle`, `circle-filled`, `cross`, `slash`, `cf-one`, `cf-zero-one`, `cf-many`, `cf-zero-many` | las del `kind` |
| `fromCard`, `toCard`, `fromRole`, `toRole` | texto en cada extremo (multiplicidad y papel) | |
| `headSize` | de 0.5 a 4: multiplica la punta | 1 |
| `opacity` | de 0 a 1 | 1 |
| `class` | uno o más estilos del archivo | |

`opacity`, `class`, `dash`, `headSize`, un `weight` con número, un color con nombre propio y, en er y class, `color` y `weight` necesitan `"format": 2`.

`{ "from": "ok", "to": "e", "label": "no", "kind": "risk", "route": "curved", "line": "dashed" }`

#### Movimiento de las conexiones (`motion`, `speed`, `travel`)

Valen en las conexiones de flow, architecture y state, en las relaciones de er y class y en las flechas libres. Sin ellos la conexión se mueve como diga la animación elegida, igual que siempre.

| Campo | Valores |
|---|---|
| `motion` | `none` (quieta siempre, también en la animación de pulsos), `dashes` (guiones que avanzan), `dot` (un punto que viaja), `glow` (la línea late) o, con `"format": 2`, el nombre de una animación del archivo |
| `speed` | `slow`, `normal`, `fast` |
| `travel` | `forward` (normal), `back` (al revés) o `both` (va y vuelve). Solo cuenta con `motion` `dashes` o `dot`, o con `carry`. Necesita `"format": 2` |
| `carry` | un paquete del archivo que pasa siempre por la conexión (no en flechas libres). Necesita `"format": 2` |
| `every` | cada cuántos milisegundos sale un paquete de `carry`: de 200 a 60000; 1200 por defecto |

`{ "from": "api", "to": "db", "motion": "dot", "speed": "fast" }` · `{ "from": "api", "to": "db", "carry": "pedido", "every": 900 }`

En la misma conexión son un error `carry` con `motion: "dot"`, y `speed` con una animación propia si no hay `carry`. Con `carry`, `speed` cambia la velocidad del paquete. Si uno viene de un estilo, gana lo escrito en la conexión.

Una conexión con `motion` se mueve sola en el HTML y en las salidas animadas (SVG, GIF, WebP, WebM, MP4), con cualquier animación o sin ninguna: en `build` empieza cuando ya apareció y en `walkthrough` se atenúa con su paso. `speed` sin `motion` cambia la velocidad del movimiento que ponga la animación. En los archivos en bucle el período se ajusta un poco para que el final calce con el comienzo; con `slow` el bucle sin animación dura 4 s en vez de 2, salvo en los guiones. Con movimiento reducido el dibujo queda quieto y completo, y las salidas fijas (SVG, PNG, PDF) no cambian.

Lo que no para nunca (`every` y la duración de una animación propia) va al tiempo que escribes, y un GIF o un video dura hasta que todo vuelve a empezar junto: unos 2 segundos como mínimo. Si en 20 segundos los tiempos no coinciden en un cuadro entero, Oak los cambia un 2 % como máximo para que la vuelta cierre. Si eso no alcanza, prueba lo mismo hasta 40 segundos y después hasta 60. Y si coincidieran todavía más tarde, los cambia lo menos que puede. Con pasos, o con una duración total escrita en `animate`, manda esa duración y lo que no para va un poco más rápido o más lento para caber en ella, pero la vuelta nunca es más corta que el `every` o la animación más lentos.

Las etiquetas se ubican después de trazar todas las conexiones: no tapan nodos, otras etiquetas ni (si hay lugar) las líneas de otras conexiones. Las ramas de una decisión salen por lados distintos del rombo cuando el lado hacia el destino ya está ocupado. Qué pasa de este aspecto a Mermaid y qué vuelve: ver **Estilos en Mermaid**.

## Animación (`animate`, `motions`, `packets`, `icons`)

`animate` guarda el guion de la reproducción, en cualquier tipo de diagrama. Con él, las salidas animadas (SVG, GIF, WebP, WebM, MP4) cuentan la historia por pasos; el HTML también, si los pasos tienen acciones. Todo lo que sigue, salvo `animate` con pasos de `ids`, necesita `"format": 2`; las acciones nuevas y los campos de un paquete necesitan `"format": 3` (ver **Datos, cuerpos y vistas (format 3)**).

```json
{
  "type": "architecture", "format": 2, "title": "Compra",
  "colors": { "listo": "#2f7d4f" },
  "motions": { "latido": { "durationMs": 600, "frames": [ { "at": 0, "scale": 1 }, { "at": 50, "scale": 1.1, "ease": "out" }, { "at": 100, "scale": 1 } ] } },
  "packets": { "pedido": { "label": "Pedido", "color": "amber", "shape": "pill", "size": 20, "trail": true }, "recibo": { "color": "listo" } },
  "nodes": [ { "id": "app", "title": "App" }, { "id": "api", "title": "API" }, { "id": "db", "title": "Pedidos" } ],
  "edges": [ { "from": "app", "to": "api", "label": "Paga" }, { "from": "api", "to": "db", "label": "Guarda" } ],
  "animate": { "preset": "scene", "loop": true, "steps": [
    { "label": "Sale el pedido", "actions": [
      { "do": "send", "packet": "pedido", "path": ["app", "api"], "overMs": 1000, "then": [
        { "do": "play", "motion": "latido", "on": "api" },
        { "do": "send", "packet": "pedido", "path": ["api", "db"], "overMs": 800, "then": [
          { "do": "set", "on": "db", "look": { "fill": "#e3f4e1", "stroke": "listo" }, "overMs": 300 }
        ] }
      ] }
    ] },
    { "label": "Vuelve el recibo", "holdMs": 2500, "actions": [
      { "do": "send", "packet": "recibo", "path": ["db", "api", "app"] }
    ] }
  ] }
}
```

- `animate`: `preset`, `durationMs` (la vuelta entera; estira o encoge todo por igual), `loop` (default `true`) y `steps`.
- `preset`: `build` (los elementos aparecen acumulándose), `walkthrough` (un paso resaltado y el resto atenuado), `pulse` (todo visible y las conexiones en marcha; no corre las acciones) y `scene` (todo visible y solo se mueven las acciones; es el que se usa si hay acciones y no nombras ninguno).
- Paso: `ids`, `edges` (`[{ "from", "to" }]`), `label` (el texto bajo el dibujo), `holdMs` y `actions`. Lleva al menos `ids`, `actions` o `label`. Con acciones dura hasta que termina la última, o `holdMs` si es más largo.

**Animación propia** (`motions`): `durationMs` de 100 a 60000 y de 1 a 20 `frames` en orden, con `at` de 0 a 100. `ease` dice cómo se llega a ese punto: `linear`, `in`, `out`, `smooth` (default), `back` (se pasa un poco y vuelve) o cuatro números `[x1, y1, x2, y2]`, con x de 0 a 1 e y de -2 a 3. Se usa siempre, con `"motion": "latido"` en una pieza o en un estilo, o en un momento, con la acción `play`. Con `"format": 3`, `burst` (de 4 a 40) hace salir chispas desde el centro de la pieza, y los puntos aceptan `scaleX` y `scaleY` (de -4 a 4, multiplican a `scale`).

Lo que cambia cada pieza, en una animación y en `set`:

| Pieza | Propiedades |
|---|---|
| Caja | `scale` (0 a 4), `scaleX` y `scaleY` (-4 a 4), `rotate`, `x`, `y`, `opacity`, `weight`, `radius`, `fill`, `stroke`, `textColor`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`; solo en `set`, de golpe: `shadow`, `dash`, `line`, `fillTo` |
| Forma libre | lo mismo, con `color` en vez de `fill`, `stroke` y `textColor`, y sin `fillTo` |
| Conexión y flecha libre | `opacity`, `color`, `weight`; solo en `set`, de golpe: `dash`, `line` (no en er y class) |
| Zona, carril, namespace | `opacity` |

**Paquete** (`packets`), todo opcional: `label`, `icon`, `color`, `textColor`, `size` (6 a 64; 14 por defecto), `shape` (`circle` por defecto, `square`, `diamond`, `hexagon`, `pill`, o `none` para dejar solo el icono) y `trail` (deja una estela). Con `"format": 3` también `fields` (hasta 12 `{ name, value, private? }`), `open` (`arrive` | `always`), `headers` y `body` (un `body` del archivo). Un campo `private` se dibuja `•••` y su valor nunca va en el SVG.

**Icono propio** (`icons`): nombre → el texto de un `.svg`. Se usa con `"icon": "own:nombre"` en cajas y paquetes. Al dibujar solo quedan formas y degradados. Si existe un icono del catálogo que sirve, prefiérelo.

**Acciones** (`actions`). Las de una misma lista empiezan juntas; las de `then` empiezan cuando termina la suya, o sea, cuando llega el paquete:

| `do` | Campos propios | Hace |
|---|---|---|
| `send` | `packet`, `path` (de 2 a 13 ids), `count` (1), `everyMs` (200), `ease` | el paquete viaja por esas conexiones; con `count`, `then` espera al último |
| `play` | `motion`, `on`, `times` (1) | reproduce una animación; `overMs` es una repetición |
| `set` | `on`, `look`, `ease`; con `"format": 3`, `metrics` | cambia el aspecto hasta el fin de la vuelta; `metrics` da valores a los medidores de la caja |
| `show`, `hide` | `on` (una **lista**), `with`, `ease` | muestra u oculta |
| `count` | `on`, `from`, `to`, `before`, `after`, `with` (`up`, `wheel`, `jump`), `ease` | cuenta el número del título de una caja o forma; 1200 ms |
| `write` | `on`, `text`, `part` (`title` \| `subtitle`), `with` (`fade`, `type`, `flip`) | cambia el subtítulo, el título o el texto de una forma; 500 ms |
| `camera` | `to` o `follow` (uno solo), `zoom` (1 a 4; 1.6), `cut`, `ease` | enfoca una pieza, todo el diagrama o sigue un paquete; 800 ms |
| `insert`, `update`, `delete` | `data`, `row` / `key`, `cells` (`update`) | agrega, cambia o quita filas de un dataset |
| `select` | `data`, `where` | marca las filas que cumplen y atenúa el resto hasta el siguiente paso |
| `data` | `packet`, `title`, `fields` | cambia el título y los campos de un paquete; `null` quita un campo |
| `value` | `data` (un dato del escenario), `to` | cambia ese dato y su etiqueta; en `taps`, los del escenario que se acaba de ver; 400 ms. No va en `animate` |

- Todas aceptan `overMs`, `delayMs` y `then`. Sin `overMs`: `send`, 900 por tramo; `play`, lo que dura la animación; `set`, 250; `show` y `hide`, 400; `count`, 1200; `write`, 500; `camera`, 800; `value`, 400.
- `on` es un id o `{ "from": "a", "to": "b" }`; en `show` y `hide`, una lista de ellos.
- `with`: `fade` (default), `grow`, `draw` (solo conexiones), `slide-left`, `slide-right`, `slide-up`, `slide-down`. En conexiones, flechas libres, zonas, carriles y namespaces, `grow` y las `slide-…` se ven como `fade`. Una pieza cuya primera acción es `show` empieza oculta. Una conexión que ningún `show` ni `hide` nombra acompaña a sus dos cajas: se dibuja con la última que aparece (o con el primer `send` que la recorre) y se va con la primera que se oculta; un `set` de su `opacity` la deja en tus manos.
- `a -> b` es la primera conexión en ese sentido; si no hay, la primera al revés.
- **Mensajes de `sequence`** (con `"format": 3`): el envío número n de `a` a `b` toma el mensaje número n de `a` a `b`, también dentro de los bloques. Se cuentan por su hora de inicio y, si empatan, por el orden del archivo; después del último se vuelve al primero. Cada tramo de un camino cuenta para su propio par y `count` es un solo envío. Si no hay mensajes en ese sentido, se usan los del otro, al revés. Cada vuelta, escenario y toque cuenta desde el primero. `play`, `set`, `show` y `hide` sobre `a -> b` nombran el primer mensaje.
- Si dos cosas cambian la misma propiedad se ve, de menos a más: el aspecto, la animación continua, `set` y `show`, y `play` mientras dura.
- Máximos: 200 acciones en 8 niveles, 60 paquetes a la vez, 60 segundos por vuelta y 600 en `count` y `times`; `x` e `y` de -4000 a 4000, `rotate` de -3600 a 3600 y `scaleX`/`scaleY` de -4 a 4 en una animación o en `set`; `burst` de 4 a 40; 100 animaciones, 100 paquetes y 40 iconos por archivo (32 KB cada uno, 256 KB en total). Los límites de los datos están en `docs/DSL.md`.

PNG, PDF y el SVG quieto muestran el dibujo completo, antes de la primera acción y sin paquetes. Con `"format": 3`, los gráficos, tablas y medidores muestran sus datos iniciales, `heat` el último momento, la traza completa, y los escenarios y toques nada. Las reglas con más detalle y los mismos ejemplos en texto están en `docs/DSL.md`.

## Datos, cuerpos y vistas (format 3)

Necesita `"format": 3` en la raíz. Trae todo lo de `format 2` y, además, los campos que siguen. La sintaxis en texto, los límites y los ejemplos en `.oak` están en `docs/DSL.md`.

| Campo | Tipo | Uso |
|---|---|---|
| `datasets` | objeto | `id` → `{ title?, columns: [{ name, type }], rows: (string \| number \| boolean \| null)[][] }`. Tipos `text`, `number`, `bool`; la primera columna es la clave. Hasta 20 datasets, 30 columnas y 500 filas |
| `bodies` | objeto | `id` → `{ format, type?, title?, text }`; formatos `json xml yaml csv form multipart sql graphql text`; hasta 100 de 64 KB |
| `scenarios` | lista | `[{ id, title?, expect?, data?, seen?, steps }]`: pasos como los de `animate`, se ejecutan en el jugador; hasta 20. `data` son los valores con los que empieza (`{ "stock": 3 }`) y `seen` dice dónde se ve cada uno: `{ "on": "base" }`, en una etiqueta de esa caja, o `{ "travels": true }`, con los paquetes; sin lugar, solo en la nota. Cambian con la acción `value` |
| `taps` | lista | `[{ on, hint?, actions }]`: acciones al tocar una pieza; `hint`: `ring`, `hand` o `none`; una por pieza |
| `traces` | lista | `[{ title, limitMs?, calls: [{ from, to, calls? }] }]`: barras bajo el dibujo con latencias de las conexiones (`latencyMs`); hasta 200 llamadas y 20 niveles |
| `heat` | objeto | `{ metric, data, on, time?, max? }`: pinta las cajas por una columna; con `time`, deslizador de momentos; la imagen quieta muestra el último |

Campos nuevos en elementos:

- Nodo de arquitectura: `endpoints: [{ id, method, path, status?, body?, note? }]` (hasta 12; métodos `GET POST PUT PATCH DELETE HEAD OPTIONS WS GRPC EVENT`); `table`, `show` (lista de columnas) y `rows` (de 1 a 20) para una tabla viva; `meter`, `meterAs` (`bar`, `dial`, `line`, `number`), `value`, `warn`, `crit`, `max`, `unit` para un medidor.
- Conexión o mensaje: `latencyMs` (de 0 a 3600000), `body` (nombre de un cuerpo).
- Gráfico: `data` (consulta) o `points` / `matrix`; nuevas clases `combo`, `scatter`, `radar`, `funnel` y `heatmap` (ver **Gráfico**).
- Forma libre: `kind: "chart"` con `chart` y `data`; en una forma común, `table` y `tableRows`.

```json
{
  "type": "architecture", "format": 3, "title": "Pedidos",
  "datasets": {
    "pedidos": {
      "title": "Pedidos de prueba",
      "columns": [ { "name": "id", "type": "number" }, { "name": "producto", "type": "text" }, { "name": "estado", "type": "text" }, { "name": "total", "type": "number" } ],
      "rows": [ [1001, "Zapatillas", "pagado", 45990], [1002, "Polera", "pendiente", 12990] ]
    },
    "cpu_dia": { "columns": [ { "name": "servicio", "type": "text" }, { "name": "cpu", "type": "number" } ], "rows": [ ["api", 40] ] }
  },
  "bodies": { "pedido": { "format": "json", "type": "application/json", "text": "{\"id\": 1001}" } },
  "packets": { "post": { "label": "POST /pedidos", "open": "arrive", "fields": [ { "name": "producto", "value": "Zapatillas" }, { "name": "token", "value": "tok_9f2", "private": true } ], "body": "pedido" } },
  "nodes": [
    { "id": "api", "title": "API", "endpoints": [ { "id": "crear", "method": "POST", "path": "/pedidos", "status": 201, "body": "pedido" } ], "table": "pedidos", "show": ["id", "producto", "estado", "total"], "rows": 6, "meter": "cpu", "meterAs": "bar", "value": 40, "warn": 70, "crit": 85, "max": 100, "unit": "%" },
    { "id": "base", "title": "Pedidos" }
  ],
  "edges": [ { "from": "api", "to": "base", "latencyMs": 20, "body": "pedido" } ],
  "taps": [ { "on": "api", "hint": "ring", "actions": [ { "do": "count", "on": "api", "from": 0, "to": 12 }, { "do": "camera", "to": "base", "zoom": 1.6 } ] } ],
  "scenarios": [ { "id": "normal", "title": "Compra normal", "expect": 201, "data": { "stock": 3 }, "seen": { "stock": { "on": "base" } }, "steps": [ { "label": "Compra", "actions": [ { "do": "send", "packet": "post", "path": ["api", "base"], "then": [ { "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 } }, { "do": "value", "data": "stock", "to": 2 } ] } ] } ] } ],
  "traces": [ { "title": "POST /pedidos", "limitMs": 250, "calls": [ { "from": "api", "to": "base" } ] } ],
  "heat": { "metric": "cpu", "data": "cpu_dia", "on": "servicio", "max": 100 }
}
```

El visor de cuerpos tapa los valores con nombres privados (`correo`, `mail`, `token`, `clave`, `password`, `contraseña`, `tarjeta`, `secret`, `rut`, `pass`, `cvv`), con un botón para mostrarlos. El archivo conserva lo escrito.

## Reutilizar y compartir (format 4)

Necesita `"format": 4` en la raíz, que incluye todo lo de `format 3`. La sintaxis en texto y las reglas están en `docs/DSL.md`, en **Reutilizar y compartir (format 4)**.

| Campo | Tipo | Notas |
|---|---|---|
| `values` | objeto | nombre → texto. Se usa como `{{nombre}}` en títulos y etiquetas |
| `templates` | objeto | nombre → campos de una caja, menos `id`, `x`, `y` y `locked`. La caja lo toma con `as`, y lo que ella dice gana |
| `transitions` | objeto | nombre → `{ durationMs, frames }`, los puntos de una entrada. Se usa en `with` de `show` y `hide`. En un diagrama `state` ese nombre es el de sus conexiones: ahí se define en la raíz de un documento de páginas o en un paquete |
| `effects` | objeto | nombre → `{ actions }`, con `"target"` en lugar de la pieza. Se usa con la acción `{ "do": "run", "effect", "on", "delayMs"? }` |
| `packages` | objeto | `dueño/nombre` → la copia entera de un paquete: `version`, `order`, `title?`, `author?`, `license?`, `hash?` y sus definiciones. No se cambia a mano |
| `class` en un estilo `.nombre` | texto | el estilo del que parte, hasta 4 niveles |

```json
{
  "type": "architecture", "format": 4, "title": "Pagos de {{company}}",
  "values": { "company": "Acme" },
  "styles": { ".base": { "order": 1, "radius": 10 }, ".critica": { "order": 2, "class": "base", "weight": 3 } },
  "templates": { "servicio": { "tech": "nestjs", "class": "critica" } },
  "transitions": { "caida": { "durationMs": 500, "frames": [{ "at": 0, "y": -60, "opacity": 0 }] } },
  "effects": { "alerta": { "actions": [{ "do": "set", "on": "target", "look": { "stroke": "red", "glow": 12 } }] } },
  "nodes": [{ "id": "api", "title": "API", "as": "servicio" }, { "id": "db", "title": "Base", "tech": "postgres" }],
  "edges": [{ "from": "api", "to": "db" }],
  "animate": { "preset": "scene", "steps": [{ "actions": [{ "do": "show", "on": ["api"], "with": "caida", "then": [{ "do": "run", "effect": "alerta", "on": "api" }] }] }] }
}
```

### Elementos (format 6)

Con `"format": 6`, una plantilla dice qué hay dentro de sus cajas (`parts`), y la caja lo llena. Sirve en `architecture`, `flow`, `state` y `class`.

```json
{
  "type": "architecture", "format": 6,
  "templates": { "servicio": { "w": 210, "h": 92, "parts": {
    "title": { "kind": "text", "at": "top-left", "x": 12, "y": 12 },
    "version": { "kind": "text", "at": "top-right", "x": 12, "y": 14, "size": 10 },
    "salud": { "kind": "status", "at": "bottom-right", "x": 13, "y": 12 },
    "sql": { "kind": "port", "side": "right" }
  } } },
  "nodes": [{ "id": "pagos", "title": "Pagos", "as": "servicio", "parts": { "version": "v2.1", "salud": "warn" } }, { "id": "base", "title": "Base" }],
  "edges": [{ "from": "pagos.sql", "to": "base" }]
}
```

Cada parte lleva `kind`: `text`, `icon`, `figure`, `line`, `status` o `port`. `title`, `sub` e `icon` muestran lo que ya dice la caja. Una conexión termina en un puerto con `caja.puerto`. Hasta 24 partes y 16 puertos.

## 1. Flujo (`type: "flow"`) — actividad UML

```json
{
  "type": "flow", "title": "Ingesta", "aspect": 2.4,
  "lanes": [ { "id": "core", "title": "Core ingest", "nodes": ["s", "parse", "ok", "save", "e"] } ],
  "nodes": [
    { "id": "s", "kind": "start" },
    { "id": "parse", "label": "Parse + validar", "sub": "zod" },
    { "id": "ok", "kind": "decision", "label": "¿Válido?" },
    { "id": "save", "label": "Guardar", "status": "exist", "icon": "db" },
    { "id": "e", "kind": "end" }
  ],
  "edges": [
    { "from": "s", "to": "parse" }, { "from": "parse", "to": "ok" },
    { "from": "ok", "to": "save", "label": "sí" }, { "from": "ok", "to": "e", "label": "no" },
    { "from": "save", "to": "e" }
  ]
}
```

- `kind`: `start`, `end`, `action` (default), `decision` (rombo con texto), `fork` (barra), `note`. También `terminator`, `data`, `document`, `multi-document`, `predefined`, `database`, `manual-input`, `manual-operation`, `preparation`, `connector`, `off-page`, `delay`, `display`, `annotation`, `loop-limit`, `internal-storage`, `stored-data`, `direct-data`, `sequential-data`, `sort`, `collate`, `merge`, `extract`, `or`, `summing-junction`, `punched-card`, `paper-tape`, `parallel-mode`; DFD (`dfd-process`, `dfd-external`, `dfd-store`); UML (`call-behavior`, `object-node`, `pin`, `send-signal`, `accept-event`, `accept-time`, `flow-final`) y BPMN (`bpmn-task`, `bpmn-subprocess`, `bpmn-call`, `bpmn-event`, `bpmn-gateway`, `bpmn-data-object`, `bpmn-data-store`, con su señal en `marker`: `user`, `service`, `start`, `end`, `exclusive`, `parallel`…).
- `label`, `sub` (línea pequeña), `icon`, `status` (`exist` → etiqueta IMPLEMENTADO, `open` → ABIERTO, `prop` → caja ámbar punteada, `risk` → caja roja).
- Las etiquetas que salen de una decisión se escriben como guarda: `"sí"` → `[sí]`.
- `lanes` (carriles): con `direction: "right"` se apilan uno bajo otro; las flechas entre carriles se trazan solas por el espacio entre ellos. Los nodos sin carril van en una franja superior sin título.

## 2. Arquitectura (`type: "architecture"`) — contexto / despliegue / C4

```json
{
  "type": "architecture", "title": "Despliegue",
  "zones": [
    { "id": "gcp", "title": "GCP · VPC privada", "kind": "gcp",
      "nodes": [ { "id": "sql", "title": "Cloud SQL · PostgreSQL 18", "stereotype": "«cloud service»", "icon": "db", "box3d": true, "lines": ["IP privada", "una sola instancia"] } ],
      "zones": [ { "id": "run", "title": "Cloud Run", "note": "«execution environment»", "nodes": [ { "id": "api", "title": "Core API", "icon": "api", "status": "exist" } ] } ] },
    { "id": "store", "title": "Tienda", "kind": "store", "nodes": [ { "id": "scale", "title": "Balanza", "icon": "scale", "box3d": true } ] }
  ],
  "nodes": [ { "id": "src", "title": "Fuente (PMM)", "variant": "ext" } ],
  "edges": [ { "from": "src", "to": "api" }, { "from": "sql", "to": "api", "label": "TCP 5432 · lee" }, { "from": "api", "to": "scale", "kind": "both" } ]
}
```

- Nodo: `title`, `stereotype` («device», «VM»…), `lines` (texto chico), `icon`, `variant`, `box3d` (nodo 3D de despliegue UML), `status` (etiqueta en la esquina), `width` (fija el ancho).
- `variant`: `default` (blanco, borde azul), `soft` (gris), `dark` (cabecera azul, texto blanco), `ext` (externo, borde punteado gris), `prop` (ámbar punteado), `risk` (rojo).
- Zonas (`zones`, se pueden anidar): `kind` = `gcp` (naranja muy claro), `country` (beige, red corporativa / datacenter), `store` (verde claro, tienda), `plain` (solo borde). `note` = subtítulo de la zona.
- C4: el nodo lleva `kind` (`box`, `person`, `external-person`, `system`, `external-system`, `container`, `component`, `database`, `queue`, `webapp`, `mobile`) y la zona también (`boundary`, `enterprise-boundary`, `system-boundary`, `container-boundary`, `deployment-node`).
- Las flechas se pueden conectar entre nodos de zonas distintas.
- Mapas del código (los arma `discover`): el nodo lleva `source` (carpeta del repo, `src/render`, o paquete externo, `dep:postgres`) y la conexión lleva `evidence` (`["src/cli.ts:12", …]`, las líneas que la prueban). Al pasar el mouse, el SVG muestra la ruta y la evidencia. `drift` compara por `source`: los nodos sin `source` son tuyos y no se comparan.

## 3. Gantt (`type: "gantt"`) — plan en cascada

```json
{
  "type": "gantt", "title": "Plan", "today": "2026-12-01", "workdays": false,
  "sections": [
    { "title": "Análisis", "tasks": [
      { "id": "req", "name": "Requisitos", "start": "2026-11-02", "duration": "2w", "status": "done", "owner": "Arquitectura" },
      { "id": "dis", "name": "Diseño", "after": "req", "duration": "10d", "status": "active", "progress": 60 },
      { "id": "m1", "name": "Diseño aprobado", "after": "dis", "milestone": true }
    ] },
    { "title": "Construcción", "color": "blue", "tasks": [
      { "id": "api", "name": "API", "after": "m1", "lag": "2d", "duration": "3w", "label": "v1" }
    ] }
  ],
  "holidays": ["2026-12-25"], "summaries": true, "critical": true, "workload": true,
  "markers": [{ "date": "2026-12-31", "label": "Cierre de año", "color": "amber" }],
  "baseline": { "api": { "start": "2026-12-07", "end": "2026-12-25" } }
}
```

- Tarea: `start` (YYYY-MM-DD) **o** `after` (id o lista de ids: empieza el día siguiente al fin del último). Duración con `duration` (`5d`, `2w`) **o** `end` (inclusivo). `milestone: true` = rombo.
- `status`: `planned` (marrón), `active` (contorno + relleno según `progress`), `done` (naranja), `prop` (amarillo oscuro punteado), `risk` (rojo).
- `today` dibuja la línea "Hoy". `workdays: true` cuenta solo lunes a viernes. `scale`: `auto` | `day` | `week` | `month`.
- Las dependencias (`after`) se dibujan como flechas grises.
- `holidays`: lista de feriados (`["2026-12-25", "2027-01-01"]`). No cuentan en las duraciones (con o sin `workdays`), ninguna tarea empieza en uno y se sombrean en la línea de tiempo.
- `color` en una sección o en una tarea (la tarea gana): `teal` | `green` | `amber` | `red` | `gray` | `blue`. Tiñe la barra, el hito y las flechas que salen de la tarea; el `status` sigue decidiendo el estilo (relleno, contorno, punteado). La leyenda agrega una muestra por sección con color.
- `markers`: líneas verticales con etiqueta, como "Hoy": `[{ "date": "2027-02-26", "label": "Límite rollout", "color": "amber" }]` (`color` por defecto `red`). La escala se amplía para mostrarlas.
- `summaries: true` dibuja en la fila de cada sección una barra resumen desde su primer inicio hasta su último fin, en el color de la sección.
- `critical: true` marca la ruta crítica: tareas sin holgura antes del fin del plan (contorno rojo) y las flechas entre ellas (rojas). Una tarea con `start` explícito posterior al fin de sus predecesoras les da holgura.
- `label` en una tarea: texto corto sobre la barra (o al lado si no cabe). `barText` elige qué se escribe: `label` (por defecto, solo las tareas con `label`), `owner`, `name` o `none`.
- `lag` en una tarea con `after`: espera tras el fin de la última predecesora (`2d`, `1w`), contada como una duración (días hábiles con `workdays` o feriados). `0d` no cambia nada. La ruta crítica la tiene en cuenta.
- `collapsed: true` en una sección: oculta sus tareas y dibuja solo su barra resumen (aunque `summaries` sea `false`), con ▸ y la cantidad de tareas. Las flechas desde o hacia sus tareas llegan a esa barra; las fechas, la ruta crítica y la escala siguen usando todas las tareas.
- `baseline`: fechas acordadas por id de tarea, `{ "api": { "start": "2026-12-07", "end": "2026-12-18" } }` (inclusivas; un hito usa `start` = `end` = su fecha). Se dibuja una barra gris fina bajo la tarea y el atraso en días hábiles (`+3d` en rojo, `−2d` en verde si se adelantó). Los ids que no son tareas se ignoran. La escala se amplía para mostrarla.
- `workload: true` agrega al final "Carga por persona": una fila por `owner` (en orden de aparición) con cuántas de sus tareas (sin hitos) se superponen en cada día, semana o mes de la escala: 1 gris, 2 ámbar, 3 o más rojo.

## 4. Secuencia (`type: "sequence"`) — UML

```json
{
  "type": "sequence", "title": "Login", "autonumber": true,
  "participants": [
    { "id": "u", "label": "Cliente", "kind": "actor" },
    { "id": "api", "tech": "nestjs" },
    { "id": "db", "tech": "postgres", "kind": "database" }
  ],
  "steps": [
    { "from": "u", "to": "api", "label": "POST /login", "activate": true },
    { "from": "api", "to": "db", "label": "SELECT usuario" },
    { "block": "alt", "label": "clave correcta",
      "steps": [ { "from": "api", "to": "u", "label": "200 + JWT", "kind": "reply", "deactivate": true } ],
      "else": [ { "label": "clave incorrecta", "steps": [ { "from": "api", "to": "u", "label": "401", "kind": "reply", "deactivate": true } ] } ] },
    { "note": "El JWT dura 15 min", "over": ["u", "api"] }
  ]
}
```

- Participante `kind`: `participant` (default), `actor`, `service`, `database`, `queue`, `external`. `tech` o `icon` ponen el ícono.
- Mensaje `kind`: `sync` (default), `async`, `reply` (punteado), `create`, `destroy`. `activate` / `deactivate` dibujan la barra de activación.
- Pasos: mensaje, nota (`note`, `over` con 1–2 ids, `side`: `over` | `left` | `right`), separador (`divider`) y bloques (`block`: `loop`, `alt`, `opt`, `par`, `critical`, `break`, con `else` opcional). Los bloques se anidan.

## 5. Entidad–relación (`type: "er"`)

```json
{
  "type": "er", "title": "Pedidos",
  "entities": [
    { "id": "cliente", "columns": [ { "name": "id", "type": "uuid", "key": "pk" }, { "name": "email", "type": "text", "key": "uk" } ] },
    { "id": "pedido", "columns": [ { "name": "id", "type": "uuid", "key": "pk" }, { "name": "cliente_id", "type": "uuid", "key": "fk" }, { "name": "nota", "type": "text", "nullable": true } ] }
  ],
  "relations": [ { "from": "cliente", "to": "pedido", "label": "realiza", "fromCard": "one", "toCard": "zero-many", "fromColumns": ["id"], "toColumns": ["cliente_id"] } ]
}
```

- Entidad `kind`: `entity` (default), `view`, `routine`; y en notación de Chen `weak-entity`, `associative`, `attribute`, `key-attribute`, `multivalued`, `derived`, `relationship`, `identifying-relationship`.
- Entidad: `id` es el nombre de la tabla en SQL; `label` es el nombre visible opcional. En ER, los ids que genera el editor usan `_` (`pedido_cliente`, `entidad_2`); los ids existentes no se reescriben. Un id con punto es `esquema.tabla` (`ventas.pedidos`).
- Columna: `name`, `type`, `key` (`pk`, `fk`, `uk`), `nullable`, `note`.
- Cardinalidad (pata de gallo): `one`, `zero-one`, `many`, `zero-many`. `identifying: true` = línea sólida; si no, punteada.
- Relación: `from`, `to`, `label`, `fromCard`, `toCard`, `identifying` y, opcionales, `fromColumns` / `toColumns` (misma cantidad de columnas; `fromColumns[i]` de `from` se empareja con `toColumns[i]` de `to`). El lado muchos guarda la clave foránea. Una relación con estas columnas está *vinculada*; sin ellas, el SQL deduce la clave por nombre. Una relación es una clave foránea: puede haber varias entre las mismas dos entidades (por ejemplo, dirección de boleta y de envío). En N:N no llevan columnas: el SQL crea una tabla de unión.
- En el panel, la sección **Clave foránea** de una relación permite **Vincular automáticamente**, elegir las columnas de cada lado (`+ Columna` para clave compuesta) o **Quitar vínculo**. `connect` en ER vincula la relación o agrega la columna FK que falte; una segunda relación entre las mismas tablas necesita una columna `fk` libre o `fromColumns` / `toColumns` explícitos. `relation_key` hace lo mismo en el editor y en MCP.
- Se puede arrastrar en el panel: las posiciones van en `positions`, como en arquitectura.

### Exportar ER a SQL y leer una base de datos

- **ER → SQL**: `open-arch-kit convert modelo.json --to sql --dialect postgres|mysql|mariadb|sqlite|sqlserver [--out esquema.sql]` o la tool `convert` del MCP. Solo los diagramas `er` se convierten; el dialecto por defecto es `postgres`. En el panel, la sección SQL de **Exportar** permite **Copiar SQL** o **Descargar .sql** (`<nombre>.<dialecto>.sql`) en los 5 dialectos y recuerda el último elegido. Un tipo de columna que no tiene la forma de un tipo SQL (`varchar(80)`, `numeric(12,2)[]`, `enum('a','b')`) no se escribe: se usa el tipo por defecto y se avisa.
- Una relación vinculada se exporta con su clave exacta (`fromColumns` / `toColumns`, aunque las columnas referenciadas no sean la `pk`); si nombra columnas o entidades que no existen, se informa y se trata como sin vínculo. Una relación sin vínculo deduce la clave por nombre y agrega las columnas que falten con su aviso. Las relaciones 1:1 agregan la restricción `unique`; las N:N crean una tabla de unión. Un id con punto se escribe calificado: `ventas.pedidos` → `"ventas"."pedidos"`.
- **Base de datos → ER**: `open-arch-kit discover-db --url-env DATABASE_URL --out docs/base.oak` (o `.json`) o `--sqlite datos/tienda.db`; acepta `--schema` (repetible), `--tables a,b`, `--dialect` y `--timeout <segundos>` (cuánto esperar a la base en total, 15 por defecto; súbelo si es grande o lenta). Con `--full` (apagado por defecto) también lee índices, vistas, procedimientos y funciones, checks, triggers y detalles de columnas, y escribe un informe en texto (en inglés) por stderr; stdout sigue llevando solo el diagrama. El informe se corta en unos 40.000 caracteres e indica cuánto quedó fuera. Los cuerpos de vistas, rutinas y triggers solo se leen para saber qué usan y nunca se guardan. Un MySQL 8 que está en otro equipo necesita `?ssl-mode=VERIFY_IDENTITY` al final de la URL (o `REQUIRED` si su certificado es propio). Imprime la fuente enmascarada, la cantidad de tablas y relaciones y las advertencias; el nombre del diagrama sale del nombre de la base. La tool del MCP `discover_database` acepta `urlEnv`, `sqlitePath`, `dialect`, `schemas`, `tables`, `timeoutSeconds`, `full` (agrega el informe antes del diagrama) y `outPath` opcional (`.oak` o `.json`), y devuelve el diagrama ER, el resumen y las advertencias. Cada clave foránea del catálogo produce una relación con sus columnas en `fromColumns` / `toColumns` (las N:N y las relaciones sin columnas quedan una por par); si no puede nombrar las columnas referenciadas, queda sin vínculo.
- **Panel web local**: el diálogo de importación de base de datos usa la ruta local `POST /api/discover-db` con `{ url?, sqlitePath?, dialect?, schemas?, tables?, full?, timeoutSeconds? }` (`full` es la casilla del diálogo para dibujar índices, vistas y procedimientos), que devuelve `{ text, name, dialect, warnings }`. Esa ruta no existe en el servidor en la nube.
- **Seguridad**: la URL de conexión lleva contraseña. No se registra, no se escribe en disco, no aparece en mensajes de error ni en resultados de tools, y no se envía al modelo; se enmascara como `usuario:***@host`. Prefiere `--url-env` / `urlEnv` (nombre de la variable de entorno): `--url` queda en el historial de la shell. La introspección lee solo metadatos (`information_schema`, `pg_catalog`, `sys.*`, `PRAGMA`), nunca datos de tablas, y usa sesiones de solo lectura donde el driver lo permite (PostgreSQL read-only, MySQL/MariaDB `START TRANSACTION READ ONLY`, SQLite `readOnly`). La tool MCP `discover_database` no tiene argumento `url`. Los drivers PostgreSQL, MySQL/MariaDB y SQL Server son opcionales (`npm i pg mysql2 mssql`); SQLite usa `node:sqlite` (Node 22.5+).

## 6. Clases (`type: "class"`) — UML

```json
{
  "type": "class", "title": "Dominio",
  "classes": [
    { "id": "Repo", "stereotype": "interface", "methods": ["+guardar(p: Pedido): void"] },
    { "id": "PedidoRepo", "attributes": ["-db: Pool"], "methods": ["+guardar(p: Pedido): void"] },
    { "id": "Pedido", "attributes": ["+id: string", "+total: number"] }
  ],
  "relations": [
    { "from": "PedidoRepo", "to": "Repo", "kind": "implementation" },
    { "from": "PedidoRepo", "to": "Pedido", "kind": "dependency", "label": "usa" }
  ],
  "namespaces": [ { "id": "infra", "title": "infraestructura", "classes": ["PedidoRepo"] } ]
}
```

- Miembros como texto UML: `+` público, `-` privado, `#` protegido, `~` paquete.
- Relación `kind`: `inheritance`, `implementation`, `composition`, `aggregation`, `association` (default), `dependency`, `directed-association`, `usage`, `include`, `extend`, `anchor`. `fromCard` / `toCard` = multiplicidad ("1", "0..*"); `fromRole` / `toRole`, el papel.
- Clase `kind`: `class` (default), `object`, `package`, `component` (con `ports`: `provided`, `required`, `both`), `node`, `actor`, `usecase`, `note`, `artifact`, `device`, `execution-environment`, `provided-interface`, `required-interface`.
- Sentido: en `inheritance` / `implementation`, `from` = hija y `to` = padre o interfaz. En `composition` / `aggregation`, `from` = el todo (lleva el rombo) y `to` = la parte. Igual que Mermaid: `Car *-- Wheel`.

## 7. Estados (`type: "state"`) — máquina de estados UML

```json
{
  "type": "state", "title": "Pedido",
  "states": [
    { "id": "ini", "kind": "start" },
    { "id": "pendiente", "label": "Pendiente" },
    { "id": "pago", "label": "En pago", "states": [
      { "id": "p0", "kind": "start" }, { "id": "autoriza", "label": "Autorizando", "do": "llamar PSP" }, { "id": "ok", "kind": "choice" }
    ] },
    { "id": "pagado", "label": "Pagado", "entry": "emitir boleta" },
    { "id": "fin", "kind": "end" }
  ],
  "transitions": [
    { "from": "ini", "to": "pendiente" }, { "from": "pendiente", "to": "pago", "label": "pagar" },
    { "from": "p0", "to": "autoriza" }, { "from": "autoriza", "to": "ok" },
    { "from": "ok", "to": "pagado", "label": "[aprobado]" }, { "from": "ok", "to": "pendiente", "label": "[rechazado]" },
    { "from": "pagado", "to": "fin" }
  ]
}
```

- Estado `kind`: `state` (default), `start`, `end`, `choice`, `fork`, `join`, `history`, `junction`, `deep-history`, `entry-point`, `exit-point`, `terminate`. `entry`, `exit`, `do` = actividades internas. `states` anidados = estado compuesto.
- Se puede arrastrar en el panel (`positions`).

## 8. Mapa mental (`type: "mindmap"`)

```json
{
  "type": "mindmap", "title": "Plataforma de precios", "layout": "both",
  "root": { "label": "Precios", "children": [
    { "label": "Fuentes", "children": [ { "label": "ERP", "tech": "erp" }, { "label": "Competencia" } ] },
    { "label": "Riesgos", "status": "risk", "children": [ { "label": "Datos tarde", "note": "SLA 6 h" } ] }
  ] }
}
```

- Nodo: `label`, `tech` / `icon`, `note`, `status`, `children`. `layout`: `both` (ramas a los dos lados, default) o `right`.

## 9. Git (`type: "gitgraph"`)

```json
{
  "type": "gitgraph", "title": "Release 1.2", "mainBranch": "main",
  "actions": [
    { "do": "commit", "message": "base" },
    { "do": "branch", "name": "develop" },
    { "do": "commit", "message": "feature A" },
    { "do": "checkout", "name": "main" },
    { "do": "commit", "message": "hotfix", "kind": "highlight" },
    { "do": "merge", "name": "develop", "tag": "v1.2.0" }
  ]
}
```

- Acciones como en Mermaid `gitGraph`: `commit` (`message`, `id`, `tag`, `kind`: `normal` | `highlight` | `reverse`), `branch`, `checkout`, `merge` (`tag`, `id`), `cherry-pick` (`id`). `direction: "down"` = vertical.

## 10. Gráfico (`type: "chart"`)

```json
{
  "type": "chart", "title": "Ventas por mes", "kind": "bar", "unit": "MM$",
  "categories": ["Ene", "Feb", "Mar"],
  "series": [ { "name": "Real", "values": [120, 135, 150] }, { "name": "Meta", "values": [130, 140, 150], "status": "prop" } ]
}
```

- `kind`: `bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `donut` y, con `"format": 3`, `combo`, `scatter`, `radar`, `funnel`, `heatmap`. Torta y dona usan la primera serie; con `"format": 3` tienen como máximo 6 partes contando «Otros» (las 5 más grandes y el resto), porcentajes que suman 100 y el total en el hueco de la dona.
- `unit` (sufijo), `yMin` / `yMax`, `showValues` (default `true`). Serie con `status: "prop"` = proyección.
- Con `"format": 3`: `combo` dibuja barras y una línea con el acumulado en dos paneles con un solo eje x (nunca dos ejes y); `scatter` usa `points: [{ x, y, group?, size?, label? }]`, con una forma y color por grupo; `radar` dibuja de 3 a 8 ejes (valores negativos como 0); `funnel` dibuja la primera serie con el porcentaje del inicio y lo perdido; `heatmap` usa `matrix: { x, y, values }` (o `categories` y `series`). Las líneas y áreas piden un eje ordenado (número o fecha) o avisan.
- `data`: consulta a un `dataset` del archivo: `{ "from", "by"?, "sum"?, "count"?, "avg"?, "split"?, "x"?, "y"?, "color"?, "size"?, "max"?, "steps"?, "sort"?, "top"? }`. Sin `sum` ni `avg` cuenta filas; un `null` en números se salta; `sort` es `value` o `name`; `top` junta el resto en «Otros». Con `data` no van `categories`, `series`, `points` ni `matrix`.

```json
{
  "type": "chart", "format": 3, "title": "Ventas por hora", "kind": "combo", "unit": "M CLP",
  "datasets": { "pedidos": { "columns": [ { "name": "hora", "type": "number" }, { "name": "total", "type": "number" } ], "rows": [ [9, 58980], [10, 45990] ] } },
  "data": { "from": "pedidos", "by": "hora", "sum": "total", "sort": "name" }
}
```

## 10b. Sankey (`type: "sankey"`) — flujo de cantidades

```json
{
  "type": "sankey", "format": 3, "title": "Por dónde pasan los pedidos", "unit": "$",
  "nodes": [ { "id": "web", "title": "Sitio web" }, { "id": "pagado", "title": "Pagado", "color": "green" } ],
  "links": [ { "from": "web", "to": "pagado", "value": 120 } ]
}
```

- `nodes`: `[{ id, title?, color? }]`; `links`: `[{ from, to, value }]` con `value` mayor que 0. Un ciclo es un error.
- O `data` (la misma consulta del gráfico): `steps` son las columnas de cada nivel, `color` agrupa las bandas. No van juntas con `links`.
- `unit` (sufijo), `direction` (`right` o `down`). Hasta 60 nodos y 200 conexiones.

## 10c. Topic (`type: "topic"`) — particiones y grupos

```json
{
  "type": "topic", "format": 3, "id": "pedidos", "title": "Pedidos", "partitions": 3, "keyName": "cliente",
  "events": [ { "key": "Ana", "label": "creado", "partition": 0, "offset": 0 }, { "key": "Beto", "label": "creado", "partition": 1, "offset": 0 } ],
  "groups": [ { "id": "correo", "title": "Correo", "paceMs": 1500, "stopMs": 2300, "backMs": 7300, "committed": [1, 1, 0] } ]
}
```

- `events`: `[{ key?, label, partition?, offset? }]`; sin `partition`, se calcula con `(murmur2(clave) & 0x7fffffff) % partitions`; los eventos sin clave se quedan en una partición por lote.
- `groups`: `[{ id, title?, paceMs?, stopMs?, backMs?, committed? }]`; el offset confirmado es el siguiente a leer; el lag es el final menos el confirmado; leer no borra y el orden vale solo dentro de cada partición.
- Hasta 12 particiones, 200 eventos y 6 grupos.

## 11. Wireframe (`type: "wireframe"`)

```json
{
  "type": "wireframe", "title": "Checkout", "device": "phone",
  "screens": [ { "title": "Pago", "elements": [
    { "kind": "navbar", "text": "Acme" },
    { "kind": "title", "text": "Pagar pedido" },
    { "kind": "input", "text": "Número de tarjeta" },
    { "kind": "row", "children": [ { "kind": "input", "text": "MM/AA" }, { "kind": "input", "text": "CVV" } ] },
    { "kind": "checkbox", "text": "Guardar tarjeta", "checked": true },
    { "kind": "button", "text": "Pagar $12.990", "variant": "primary", "width": "fill", "note": "Deshabilitado hasta validar" }
  ] } ]
}
```

- `device`: `phone`, `tablet`, `desktop` (también por pantalla). Varias `screens` van lado a lado.
- Controles (`kind`): contenedores `row`, `column`, `card`, `section` (con `children`); navegación `navbar`, `sidebar`, `header`, `footer`, `tabs`, `breadcrumb`, `menu`, `pagination`, `stepper`; texto `title`, `text`, `link`, `badge`, `alert`, `divider`, `spacer`; formularios `button`, `input`, `textarea`, `select`, `search`, `checkbox`, `radio`, `toggle`, `slider`, `datepicker`; medios `image`, `avatar`, `icon`, `video`, `map`, `chart`; datos `list`, `table`, `progress`, `modal`.
- `items` = opciones, filas o pestañas. Convenciones:
  - `input`, `textarea`, `select`, `search`, `datepicker`: `items[0]` es la etiqueta sobre el campo; `text` es el placeholder.
  - `list`: cada ítem es `"título|subtítulo|valor"`.
  - `table`: celdas separadas por `|`; la primera fila es la cabecera. Una celda `[Pagado]` se dibuja como insignia.
  - `stepper`: `value` 0–100 marca el paso actual. `chart`: `items` numéricos = alto de las barras. `variant`: `default`, `primary`, `secondary`, `danger`, `ghost`. `value` 0–100 para `slider` / `progress`. `note` = nota adhesiva al lado.

## Texto, Mermaid, D2 y Structurizr

- **`.oak`**: el mismo diagrama en texto corto. Ver `docs/DSL.md`. El panel en vivo lo edita igual que un `.json` (también en el lienzo).
- **Lienzo**: un diagrama se edita en un lienzo libre con puntos, sin hoja, título ni leyenda (los gráficos sí la muestran). «Página», junto al zoom, muestra la hoja con su título y leyenda, tal como se exporta. Un diagrama nuevo empieza sin título; se agrega en las propiedades. Arrastrar en vacío selecciona lo que queda entero en el recuadro (con Alt, también lo que toca; con Shift, se suma); el lienzo se mueve arrastrando con el botón derecho, el central o con Espacio.
- **Importar**: `.mmd` / `.mermaid` (flowchart, sequence, state, er, class, mindmap, gitGraph, gantt, pie, xychart, architecture-beta), `.d2` y `.dsl` (Structurizr) se dibujan directo. Lo que no se puede llevar se informa como "no se pudo llevar".
- **Convertir**: `open-arch-kit convert archivo --to oak|json|mermaid|sql [--dialect postgres|mysql|mariadb|sqlite|sqlserver]`, la tool `convert` del MCP o "Importar…" / "Copiar como Mermaid" / SQL en el panel. Ver también **Exportar ER a SQL y leer una base de datos**.

### Estilos en Mermaid

Pasan en las dos direcciones. Lo que no cabe se informa.

| Oak | Mermaid | Dónde |
|---|---|---|
| `styles.node` | `classDef default` (en state, una clase más: Mermaid no admite `default` ahí) | flow, architecture, state, class, er |
| `styles[".nombre"]` | `classDef nombre` | igual |
| `class` de un nodo | `class a,b nombre` (`cssClass` en class) | igual |
| `fill`, `stroke`, `textColor`, `weight`, `line`, `dash`, `opacity`, `radius`, `font`, `fontSize` escritos en un nodo | `style a …` | igual; en class no hay `radius`, y en er tampoco `line`, `dash` ni `opacity` |
| `color`, `weight`, `line`, `dash`, `opacity` de una conexión, propios o de su estilo | `linkStyle` por conexión; además `dashed`/`dotted` → `-.->` y `thick` → `==>` | flow, architecture |
| `start` y `end` de una conexión: `arrow`, `circle-filled`, `cross` o `none`, al final o iguales en las dos puntas | `-->`, `--o`, `--x`, `---`, `o--o`, `x--x` | flow, architecture |
| `motion: dashes` de una conexión, con su `speed` | `a e@--> b` y `e@{ animate: true }` (o `animation: fast`) | flow, architecture |

- **Hacia Mermaid**: se pierden `align`, `valign`, `shadow` y su detalle, `fillTo`, `fillAngle`, `rotate`, `route`, `headSize`, `travel`, `carry` y `every`, las otras puntas y los otros movimientos, las animaciones, los paquetes, los iconos propios y las acciones, y también todo el estilo de las conexiones de state, class y er. Un diagrama er solo admite números enteros: `weight` y `fontSize` se redondean. Un nombre con `-` se escribe con `_`. Un archivo sin `format` pasa solo `fill`, `stroke`, `textColor`, `weight`, `line` y `opacity` de sus nodos, y nada en er.
- **Arquitectura**: `architecture-beta` no admite estilos. Si un nodo lleva alguno de los campos de la tabla, o una conexión en un archivo con `format`, sale como `flowchart`. En un archivo sin `format` y sin etiquetas, los estilos que están solo en las conexiones se pierden.
- **Desde Mermaid**: `classDef`, `class` y `style` de flowchart, state, class, er y architecture pasan a `styles`, `class` y campos propios, con `"format": 2` si hace falta. También `:::nombre` (flowchart, state, class, er), `cssClass` (class) y `linkStyle` (flowchart; `linkStyle default` pasa a `styles.edge`). De una caja se leen `fill`, `stroke`, `color`, `font-size`, `font-family`, `rx`, `ry`, `stroke-width`, `stroke-dasharray` y `opacity`; de una conexión, `stroke`, `stroke-width`, `stroke-dasharray` y `opacity`, y también `==>` (`weight: thick`), `--o`, `--x` y `e@{ animate: true }`. Un `stroke-dasharray` igual al de `dashed` (`6 4`) o `dotted` (`2 4`) pasa a `line`; otro, a `dash`. Los nombres se adaptan (`Mi_Clase` → `mi-clase`) y los colores de CSS pasan a `#rrggbb` (`white` → `#ffffff`, `#f9f` → `#ff99ff`).

## Tecnologías (`tech`) e íconos

Un nodo de arquitectura (o una acción de flujo) puede declarar `"tech": "<clave>"`. Hereda título, estereotipo e
ícono; cualquier campo que escribas (`title`, `stereotype`, `icon`) gana.

```json
{ "id": "sql", "tech": "gcp.cloudsql", "title": "Cloud SQL · PostgreSQL 18", "lines": ["IP privada"] }
{ "id": "cache", "tech": "redis" }
{ "id": "q", "tech": "aws.sqs" }
```

Catálogo completo: tool `list_tech` (filtro opcional). Grupos:

- **Google Cloud**: gcp.cloudrun, gcp.functions, gcp.gke, gcp.compute, gcp.cloudsql, gcp.alloydb, gcp.spanner, gcp.bigtable, gcp.firestore, gcp.memorystore, gcp.bigquery, gcp.gcs, gcp.pubsub, gcp.tasks, gcp.scheduler, gcp.workflows, gcp.dataflow, gcp.dataproc, gcp.composer, gcp.looker, gcp.vertexai, gcp.apigateway, gcp.apigee, gcp.lb, gcp.cdn, gcp.armor, gcp.dns, gcp.vpc, gcp.vpn, gcp.interconnect, gcp.secretmanager, gcp.kms, gcp.iam, gcp.logging, gcp.monitoring, gcp.artifactregistry, gcp.cloudbuild
- **AWS**: aws.ec2, aws.lambda, aws.ecs, aws.fargate, aws.eks, aws.rds, aws.aurora, aws.dynamodb, aws.elasticache, aws.s3, aws.sqs, aws.sns, aws.eventbridge, aws.kinesis, aws.msk, aws.stepfunctions, aws.redshift, aws.athena, aws.glue, aws.opensearch, aws.bedrock, aws.apigateway, aws.alb, aws.cloudfront, aws.route53, aws.waf, aws.vpc, aws.directconnect, aws.cognito, aws.iam, aws.secretsmanager, aws.kms, aws.cloudwatch, aws.ecr
- **Azure**: azure.appservice, azure.functions, azure.aks, azure.vm, azure.sql, azure.cosmosdb, azure.redis, azure.blob, azure.servicebus, azure.eventhubs, azure.apim, azure.frontdoor, azure.keyvault, azure.entra, azure.monitor
- **Bases de datos**: postgres, mysql, mariadb, sqlserver, oracle, sqlite, mongodb, redis, memcached, cassandra, elasticsearch, clickhouse, neo4j, influxdb, timescale, cockroachdb, snowflake, databricks, supabase, minio
- **Mensajería / datos**: kafka, rabbitmq, pulsar, nats, mqtt, spark, flink, airflow
- **Aplicación**: nestjs, nodejs, fastify, typescript, react, nextjs, vue, angular, spring, java, dotnet, python, fastapi, django, go, php, graphql
- **Infraestructura**: docker, kubernetes, helm, openshift, nginx, apache, tomcat, traefik, envoy, istio, kong, cloudflare, terraform, vault, keycloak, auth0, linux, ubuntu, redhat, windows, vmware, vpn, firewall, lb
- **Observabilidad y CI/CD**: grafana, prometheus, datadog, newrelic, sentry, opentelemetry, jaeger, github, githubactions, gitlab, jenkins, argocd
- **Genéricos**: user, browser, mobile, api, service, server, vm, db, cache, queue, topic, storage, file, sftp, mail, cron, erp, pos, scale, device, store, datacenter, dashboard, ai

Íconos (`icon`):

- **Locales** (línea fina, estilo del informe): db, server, cloud, pubsub, run, cache, scale, store, shield, lock, key, user, file, clock, alert, check, monitor, network, sync, api, history, analytics, layers, filter, trash, gear, queue, function, bucket, container, lb, cdn, gateway, firewall, browser, mobile, mail, search, ai, stream, registry, warehouse, vm, erp, chip, bell, dashboard, scheduler, cert, cluster, payment, git.
- **Logos de marca**: `"si:<slug>"` de [simpleicons.org](https://simpleicons.org) (3.400+; el proyecto es CC0, pero algunos logos tienen licencia propia: ver `notices/icons/si.md`). Busca con `list_icons` + `query`. AWS y Azure no tienen logos por producto en Simple Icons: el catálogo usa el ícono local de la función y el proveedor va en el estereotipo.
- `"iconColor": "theme"` (default): todo en el azul del informe. `"iconColor": "brand"`: logos en su color oficial (ojo: algunos son rojos o amarillos; la regla "rojo solo para riesgos" deja de cumplirse).

## Páginas (`type: "pages"`)

Todo documento tiene una o más páginas, en la web y en local. Uno con una sola página se escribe como su diagrama, sin nada más. Con dos o más, el archivo lleva la lista `pages`. El editor muestra abajo a la izquierda en cuál estás, con flechas para pasar a la anterior o la siguiente.

- **Ver todas**: el nombre de la página abre la lista. Ahí se va a una, se le cambia el nombre (`F2`), se borra (`Supr`) y se ordena arrastrando (`Alt` + `↑` `↓`). Desde 8 páginas tiene un buscador por nombre, tipo o número.
- **Agregar una página**: el botón `+` junto al nombre, o el comando `page_add`. Sirve en cualquier documento: lo que ya tenía queda como la primera página (`page-1`), y se dibuja igual.

```json
{
  "type": "pages",
  "title": "Plataforma de precios",
  "pages": [
    { "id": "arquitectura", "name": "Arquitectura", "diagram": { "file": "arch.json" } },
    { "id": "avance", "name": "Avance", "diagram": { "type": "chart", "...": "en línea" } }
  ]
}
```

- `pages[].id`: único; `name`: el nombre de la página.
- `diagram`: el spec en línea, o `{ "file": "ruta" }` relativo al archivo de páginas (`.json`, `.oak`, `.mmd`, `.d2`, `.dsl`). Los errores de un archivo referido nombran ese archivo y su línea.
- `render paginas.json` escribe `paginas-<id>.svg` / `.png` por página, **un** `paginas.html` con una pestaña por página y **un** `paginas.pdf` con una página por diagrama (cada una de su tamaño).
- `format`, `colors`, `styles`, `motions`, `packets` e `icons` en la raíz valen para todas las páginas en línea (ver **Estilos y colores con nombre**). Con `"format": 3`, `datasets` y `bodies` también.
- En `.oak`: `pages "Título"` y cada `page id "Nombre"` con su diagrama indentado debajo (ver `docs/DSL.md`).
- Mermaid y SQL no admiten varias páginas: el editor convierte la que está a la vista.

## Mapa del código y drift

- **Dibujar**: `open-arch-kit discover <carpeta> --out mapa.json` (o `.oak`), o la tool `discover_architecture`. Lee los manifiestos (package.json, go.mod, pyproject, requirements, pom, Dockerfile, docker-compose) y los imports de JS/TS, Python y Go. Cada paquete es un nodo; con `--depth modules` (default) las carpetas de `src/` también. Las bases de datos, colas y caché salen de los imports reales, no del texto.
- **Revisar**: el mapa es un borrador. Cambia títulos, agrega nodos a mano, mueve cajas en el panel: `drift` no los pisa.
- **Comparar**: `open-arch-kit drift <carpeta> --diagram mapa.json` (o la tool `drift_report`) lista partes nuevas, partes que ya no existen, tecnología cambiada y conexiones nuevas o perdidas, con su evidencia. Sale con 1 si hay diferencias: úsalo en CI.
- **Actualizar**: `--write` (o `write: true`) agrega lo nuevo, quita lo que ya no está y conserva posiciones, títulos y nodos manuales.

## Revisar el dibujo (`lint`)

- **Qué hace**: `open-arch-kit lint <archivo.oak|.json|carpeta>...` mira el dibujo terminado y escribe una línea por problema (archivo, línea, columna, regla y gravedad) y un resumen. `--profile draft|standard|presentation|strict`, `--themes light,dark`, `--widths 930,358`, `--rules R02,G04` o `--skip R02`, `--format json`, `--lang en`.
- **Salida**: 0 pasa, 1 hay problemas que bloquean, 2 la orden o la configuración están mal, 3 algo no se pudo medir.
- **Lo que ya estaba**: `--write-baseline base.json` guarda lo de hoy; con `--baseline base.json` solo bloquea lo nuevo o lo que empeora, y lo demás se sigue mostrando. Si cambia el perfil o la versión de las reglas, hay que crearla de nuevo.
- **Excepciones**: `oak-lint.json` junto al diagrama o en la carpeta actual: `profile`, `themes`, `widths`, `skip`, `limits` y `exceptions: [{ "rule", "subject", "reason", "until" }]`. El motivo es obligatorio.
- **Arreglar**: `--fix` escribe el archivo solo si no cambió mientras tanto; `--fix --dry-run` muestra el cambio y no escribe. Las líneas puestas a mano no se mueven sin `--manual-routes`.
- **Agentes**: las tools `diagram_lint` (solo lee) y `diagram_autofix` (`mode: "preview"` y después `"apply"` con `expectedRevision` y `patchId`). Están sin cuenta o con `OAK_TOOLS=all`.

## Edición con tools del MCP (comandos del editor)

El editor y el agente usan el mismo código: cada comando es uno del editor, así que hace lo mismo que el botón o el atajo (borrar entrega el contenido de una zona, mover respeta lo bloqueado, un solo paso deshacible). Se corren como operaciones de `canvas_edit` (con `file`, archivo del panel, o `path`, archivo directo) o de `cloud_edit_doc` (documento de la cuenta), y sus argumentos se piden con `command_help`. Las de diagrama llevan también `page` (página de un documento de páginas; por defecto la abierta en el panel). Con `OAK_TOOLS=all` cada comando es además una herramienta propia.

- Elementos: `add_node`, `set_text` (texto visible de un elemento; `followId` hace que el id siga al texto), `set_fields` (campos de contenido del inspector validados por su tipo; `null` quita un campo), `diagram_settings` (título, antetítulo, bajada, dirección, color de íconos y leyenda), `duplicate` (copia también las conexiones entre los duplicados), `rename` (cambia el id y actualiza conexiones, zonas, comentarios y los pasos y acciones de `animate`), `delete`, `style` (aspecto de los elementos, también su `class`; `null` quita un campo), `table_edit` (filas, columnas y celdas de una forma `table` o `list`).
- Estilos: `style_rule` trabaja sobre los estilos y colores del archivo, con `action`: `set_style` (`name`: `node`, `edge`, `shape` o `.nombre`; `look`: las propiedades, `null` quita una), `set_color` (`name`, `value`), `rename_style` y `rename_color` (`name`, `to`; cambian también los usos), `move_style` (`name`, `to`: lugar desde 0), `remove_style` y `remove_color` (si está en uso se niega y dice dónde; con `force` quita también los usos). `level` elige `file` (común a las páginas) o `page`; sin él usa el nivel donde el nombre existe, y la página para uno nuevo. Cuando dos o más elementos llevan el mismo aspecto, crea el estilo con `style_rule` y dales la `class` con `style`, en vez de repetir campos. `explain_element` dice de qué clase viene cada valor. `look_apply` pone un aspecto completo en el archivo o en una página (`look`: `signal`, `blueprint`, `terminal`, `paper`, `pastel`, `ink` o `none`; `level`: `file` o `page`).
- Disposición: `move` (respeta `locked`), `nudge` (desplaza por `dx`, `dy`; una pieza de los demás diagramas va a cualquier lugar, con su `shiftX` y su `shiftY`), `resize` (cambia el tamaño de nodos y formas libres; una pieza de los demás diagramas crece entera, con su `scale`), `rotate` (gira nodos, piezas y formas libres sobre su centro: `angle` = giro final, `by` = grados que se suman), `lock` (bloquea o desbloquea posiciones), `align` (`left|center|right|top|middle|bottom`), `distribute` (`h|v`, 3 nodos o más), `auto_arrange` (quita las posiciones fijadas; las bloqueadas se quedan), `reparent` (mueve nodos y zonas a otro carril, zona, namespace o estado compuesto, o `root`), `group` (agrupa o desagrupa formas libres; con cajas y zonas, las encierra en una zona nueva o la quita y deja su contenido), `order` (capas: `front|back|forward|backward`).
- Conexiones: `connect` (agrega una conexión con tipo, etiqueta, preset, marcadores, línea, multiplicidades y roles; en ER acepta `fromColumns` / `toColumns` y, sin ellas, vincula la relación o agrega la columna FK que falte; una segunda relación entre las mismas tablas necesita una columna `fk` libre o columnas explícitas), `reverse_edge`, `reconnect_edge` (`end`: `from|to`, `node`, `side` opcional), `edge_route` (`via`, `exit`, `enter`, `labelAt`, `reset` para el trazado manual), `relation_key` (clave de una relación ER: `action` `auto` vincula o agrega la columna FK que falte, `set` usa `fromColumns` / `toColumns`, `clear` quita el vínculo). Una conexión se nombra `"origen->destino"` o por su ruta (`edges.2`).
- Partes: `part_add`, `part_delete`, `part_duplicate`, `part_rename`, `part_key` para secuencia, mapa mental, gantt, gitgraph, gráfico y wireframe; `chart_edit` edita datos, series, categorías y tipo de un gráfico; `gantt_edit` edita enlaces, tareas, avance, fechas, secciones plegadas, línea base, hitos y feriados de una carta Gantt.
- Animación: `animation_edit` edita el bloque `animate` de cualquier tipo de diagrama, con los pasos contados desde 0: `set` (`preset`, `durationMs`, `loop`; `null` quita el campo), `auto` (escribe el orden automático como pasos), `add_step`, `update_step`, `move_step`, `remove_step` y `clear` (los pasos, o todo con `scope: "all"`). `add_step` y `update_step` toman también `actions`, la lista entera de acciones del paso. Una acción se nombra por su `step` y su lugar, una lista de números desde 0 (`[0, 1]` es la segunda acción debajo de la primera): `actionPath` en la tool, donde `path` es el archivo, y `path` en los `args` de un op `command`. `add_action` (`do`: la acción; sin lugar, al final del paso), `update_action` (`changes`; `null` quita una opción), `move_action` (`to`, `toStep`), `indent_action` (`by`: 1 la mete debajo de la anterior, -1 la saca) y `remove_action` (con `lift`, lo que tiene debajo sube un nivel). Al borrar un elemento salen también sus pasos y sus acciones, y al renombrarlo lo siguen.
- Animaciones, paquetes e iconos propios: `motion_define` (`action`: `set` con `name`, `durationMs` y `frames`; `rename`; `remove`) y `packet_define` (`set_packet` con `name` y `packet`, donde `null` quita un campo; `rename_packet`, `remove_packet`; `set_icon` con `name` y `svg`; `rename_icon`, `remove_icon`). `level` y `force` funcionan como en `style_rule`: borrar algo en uso se niega y dice dónde, y renombrar cambia sus usos.
- Portapapeles: `paste` pega nodos copiados en el editor en `x`, `y`.
- Comentarios: `start_thread`, `reply_comment`, `resolve_thread`.
- Páginas, en cualquier documento: `page_add`, `page_rename`, `page_move`, `page_delete`.
- Documento: `replace` reemplaza el documento completo en modo archivo.
- Además de comandos, `canvas_edit` tiene operaciones de bajo nivel (`set`, `add`, `delete`, `move`, `replace`). Un comando va así: `{ "op": "command", "name": "align", "args": { ... }, "page": "p1" }` para correr cualquier comando dentro de la misma lista de operaciones.

## Flujo de trabajo recomendado (agentes)

0. Si tienes `cloud_create_doc`, los diagramas viven en el editor de la persona: créalos con ella, cámbialos con `cloud_edit_doc` y dale el enlace; no abras un panel ni dejes archivos. Si no la tienes y la persona quiere ver mientras trabajas: `live_preview` con la carpeta de los specs. Después solo escribe/edita los `.json` o `.oak` en esa carpeta; el panel se actualiza solo.
1. Escribe el spec. Usa `validate` si dudas. Si dos o más elementos llevan el mismo aspecto, defínelo una vez como estilo.
2. `render_diagram` con `preview: true` → mira el PNG. Corrige: textos largos → acórtalos; diagrama muy ancho → agrega `aspect` o usa `direction: "down"`; demasiados cruces → reordena nodos/edges (el orden del JSON influye).
3. Repite hasta que se vea profesional (mínimo 2 revisiones).
4. Si piden movimiento: define primero las animaciones y los paquetes, y cuenta una idea por paso, de tres a seis pasos con un texto corto. Un paquete es un dato que viaja, un latido es que algo recibió, un cambio de color es que algo quedó distinto. Lo que no cuenta nada se queda quieto. Deja de 2 a 4 segundos en el último paso.
