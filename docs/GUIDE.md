# open-arch-kit — spec guide

A **diagram** is a JSON object with `type`. You can also write it in the **.oak** text language (shorter, see `docs/DSL.md`) or import it from Mermaid (`.mmd`), D2 (`.d2`) or Structurizr (`.dsl`). The style is fixed: that of an architecture report.

## Style rules (non-negotiable)

- Restrained: near-black ink, brown and warm neutrals, orange accent. **Dark yellow only for what is proposed** (`prop`). **Crimson red only for risks** (`risk`).
- Architecture arrows: point in the **direction the data travels**. Put who starts the connection in the label ("pull · started by Core").
- Short labels: protocol · port · verb. At most ~40 characters; they wrap on their own at 150 px.
- Do not invent data. Mark what is estimated or proposed with `status: "prop"` or `variant: "prop"`.
- The legend builds itself from the line and box types used (`legend: false` hides it).

## Fields common to every diagram

| Field | Type | Use |
|---|---|---|
| `type` | `flow`, `architecture`, `gantt`, `sequence`, `er`, `class`, `state`, `mindmap`, `gitgraph`, `chart`, `sankey`, `topic`, `wireframe` | required |
| `kicker` | string | small orange text above the title ("04 · Deployment") |
| `title` | string | title |
| `lead` | string | standfirst of 1–2 sentences |
| `direction` | `"right"` \| `"down"` | layout direction (default `right`) |
| `aspect` | number | desired width/height ratio. Breaks long rows into several (flows and architectures without zones). For a wide screen use 2–2.5 |
| `legend` | boolean | default `true` |
| `format`, `colors`, `styles` | number, object, object | named colors and styles (see **Named styles and colors**) |
| `motions`, `packets`, `icons` | objects | your own animations, packets and icons (see **Animation**) |
| `animate` | object | the steps of the playback and what happens in each one (see **Animation**) |
| `datasets`, `bodies` | objects | data tables and message texts; with `"format": 3` (see **Data, bodies and views (format 3)**) |
| `scenarios`, `taps`, `traces`, `heat` | list, list, list, object | scenarios, taps, traces and heat map; with `"format": 3` (see **Data, bodies and views (format 3)**) |
| `values`, `templates`, `transitions`, `effects`, `packages` | objects | constants, templates, your own entrances, effects and style packages; with `"format": 4` (see **Reuse and share (format 4)**) |
| `shapes` | list | free shapes drawn on top of the diagram (see below) |
| `comments` | list | pinned notes for the panel; they are **never** exported (see below) |
| `positions` | object | flow, architecture, er, class, state: corner of each box that was moved in the panel, `{ "api": { "x": 120, "y": 40 } }`. `"locked": true` locks it: it does not move when you drag, align, distribute or rearrange automatically (panel: "Lock position") |

Ids: only letters, numbers, `_ . -`.

### Free colors for nodes (`fill`, `stroke`)

The nodes of flow, architecture and state, the entities of er and the classes of class accept `fill` (background) and `stroke` (border) with a free color `#rrggbb` (6 digits). They override the look of the type, the variant and the status. On a dark fill the text turns white on its own. Use them sparingly: the style rules still apply (amber = proposed, red = risk). With `"format": 2` they also accept the palette (`teal`, `green`, `amber`, `red`, `gray`, `blue`) and the name of a color of the file. Any other value is a validation error.

**Transparency.** `fill`, `fillTo` and `stroke` also accept `#rgb`, `#rgba` and `#rrggbbaa`: the final pair goes from `00` (invisible) to `ff` (solid). `color`, `textColor` and `shadowColor` are solid; for a whole element use `opacity`.

```json
{
  "type": "flow", "format": 2,
  "colors": { "veil": "#2f6db533" },
  "nodes": [ { "id": "api", "label": "API", "fill": "veil", "stroke": "#2f6db580" }, { "id": "db", "label": "Orders", "fill": "#e0f2fe80" } ],
  "edges": [ { "from": "api", "to": "db" } ]
}
```

`{ "id": "api", "title": "Core API", "fill": "#e0f2fe", "stroke": "#2f6db5" }`

In er and class, `fill` paints the header (the title turns white or dark depending on the background) and `stroke` the frame.

### Border, gradient and opacity of nodes

They need `"format": 2` at the root. They apply to the same nodes as `fill` and `stroke`.

| Field | Values |
|---|---|
| `line` | `solid`, `dashed`, `dotted`: the border line |
| `dash` | `[dash, gap, …]`: 2 to 6 numbers from 0.5 to 64 pixels; wins over `line` when both are present |
| `weight` | `thin` (1), `normal` (1.25), `thick` (2.4) or a number from 0.5 to 24: the border width |
| `radius` | 0 to 64 pixels: the corners of rectangular boxes; the other outlines ignore it |
| `fillTo` | a color: the second one of a gradient that starts at `fill` or, without it, at the normal color of the box |
| `fillAngle` | 0 to 360: the direction of the gradient. 90, top to bottom, by default |
| `opacity` | 0 to 1: the whole element |
| `motion` | `none` or the name of an animation of the file, which always repeats (see **Animation**) |

`{ "id": "api", "title": "Core API", "fill": "#fff6ef", "fillTo": "#ffdcc7", "fillAngle": 120, "radius": 16, "dash": [8, 4] }`

### Named styles and colors (`format`, `colors`, `styles`, `class`)

When two or more elements have the same look, define it once and give its `class` to each one. A look used only once goes on the element itself.

```json
{
  "type": "flow", "format": 2,
  "colors": { "brand": "#c33c00" },
  "styles": {
    "node": { "order": 1, "shadow": "soft" },
    ".critical": { "order": 2, "fill": "#fde8e8", "stroke": "brand", "weight": 2.5 },
    ".payment": { "order": 3, "color": "brand", "weight": 3.5 }
  },
  "nodes": [ { "id": "charge", "label": "Charge", "class": "critical" }, { "id": "save", "label": "Save", "class": ["critical"] } ],
  "edges": [ { "from": "charge", "to": "save", "class": "payment" } ]
}
```

- `format`: `2`, `3`, `4`, `5` or `6`, at the root. `6` brings everything in `5` and lets a template have parts and ports (see **Elements (format 6)**). `5` brings everything in `4` and dresses every piece, the zones and the page. `2` brings this section and **Animation**; `3` brings everything in `2` plus data, bodies, scenarios, `on tap`, traces, heat, live tables, gauges, charts with data, new actions, `sankey` and `topic` (see **Data, bodies and views (format 3)**). `4` adds constants, templates, transitions, effects and packages (see **Reuse and share (format 4)**). Without it, using any of this is an error that says what to write. The commands add it on their own.
- `colors`: name → `#rrggbb` (or with transparency, `#rrggbbaa`, for backgrounds and borders). Works in `fill`, `fillTo`, `stroke`, `color`, `textColor` and `shadowColor`, also inside an animation, a packet or an action.
- `styles`: `node`, `edge` and `shape` are the look of all boxes, connections and free shapes; `.name` is a style to use with `class` (without the dot). `order` is a required integer: between two classes, the one with the higher `order` wins.
- From weakest to strongest: the theme, the `kind` and the `status`; `node`, `edge` or `shape`; the classes, by their `order`; what is written on the element.
- Box properties: `fill`, `fillTo`, `fillAngle`, `stroke`, `radius`, `textColor`, `font`, `fontSize`, `align`, `valign`, `shadow`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`, `line`, `dash`, `weight`, `opacity`, `motion`. Connection properties: `color`, `line`, `dash`, `weight`, `opacity`, `route`, `start`, `end`, `headSize`, `motion`, `speed`, `travel`, `carry`, `every` (in er and class, without `line`, `dash`, `start` or `end`). The full table, the limits and what an earlier program does with a new file are in `docs/DSL.md`.
- A name that does not exist is ignored when drawing, with a warning. `validate` and saving do report it as an error.
- In a document of pages, `format` goes at the root. The `colors`, `styles`, `motions`, `packets` and `icons` of the root apply to all inline pages; those of a page fully replace the common ones with the same name.

### Stacking order (`z`)

Nodes (flow, architecture, state, er, class) and free shapes accept `z`: an integer (-1000000 to 1000000) that sets which one is painted on top when they overlap. The default is 0 and higher = closer to the front; nodes and free shapes share the same stack. Edges and zones do not change. In `.oak`: `a "A" [z: 2]`; 0 is not written. A value that is not an integer or is out of range is a validation error. In MCP, the `order` tool changes the layers without you computing `z`: `{ ids, to }` with `to` = `front` (to the front), `back` (to the back), `forward` or `backward` (one level; they require exactly one id). With several ids, `front`/`back` keep their relative order; it writes only the `z` values that change (`0` is removed) and writes nothing if they are already there. `style` also accepts `z`, but `order` is better for ordering.

`{ "id": "api", "title": "Core API", "z": 2 }`

### Everything can be changed (`format 5`)

With `"format": 5`, all 13 diagram types can be dressed completely. The commands set the number on their own.

- **The page**: `styles.page`, only one. `fill`, `fillTo` and `fillAngle` (background), `aura` and `auraTo` (two soft lights), `pattern` (`none`, `grid`, `dots`, `lines`, `cross`, `diagonal`) with `patternColor` and `patternSize` (6 to 200), `patternMotion` and `auraMotion` (`none`, `drift`, `pulse`: they move the drawing and the lights) with `speed`, `pad` (space around, 0 to 200), `textColor`, `subColor`, `font`, `accent` (main color), `surface` and `stroke` (soft background and lines of the pieces) and `series` (up to 8 colors).
- **The zones**: `styles.zone` reaches zones, lanes, namespaces, composite states, sequence blocks, gantt sections and wireframe screens.
- **The pieces**: `styles.node` and `styles.edge` also dress the pieces and lines of sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey and topic.
- **Shape and light** of boxes, pieces and zones: `figure` (`rect`, `pill`, `ellipse`, `cut`, `hexagon`, `slant`, `tag`, `ticket`, `diamond`), `glow` (0 to 40) and `glowColor`, and `subColor`. Boxes and pieces only: `iconColor`, `iconFill`, `scale` (0.25 to 4), `rotate`, `shiftX` and `shiftY` (-4000 to 4000); their connections follow them. Also `motion`: `none` or the name of an animation of the file; zones take it too. Zones only: `titleFill`, `titleCase` (`upper`, `plain`) and `titlePlace` (`inside`, `border`, `above`).
- **The lines**: `corner` (0 to 64), `glow`, `glowColor`, `labelFill`, `labelStroke`, `labelColor`, `labelFont` and `labelSize`.

All of them go in a style, in a class or on the element itself; those of the page, only in `styles.page`.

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
  "steps": [{ "from": "web", "to": "api", "label": "Requests" }]
}
```

The `look_apply` command sets a complete look in one go: `signal`, `blueprint`, `terminal`, `paper`, `pastel` or `ink`; `none` removes it.

### Text style (`textColor`, `font`, `fontSize`, `align`, `valign`)

All optional; without them the text looks as usual. They apply to nodes of flow, architecture and state, entities of er, classes of class and free shapes `rect`, `ellipse`, `diamond` and `text`. On a free arrow only `textColor`, `font` and `fontSize` count.

| Field | Values |
|---|---|
| `textColor` | `teal`, `green`, `amber`, `red`, `gray`, `blue` or `#rrggbb` |
| `font` | `sans` (the theme one), `serif`, `mono`, `hand` (handwritten). They use system fonts, so the exported SVG/PNG looks the same |
| `fontSize` | 8 to 48. Scales all the text of the element and automatic boxes grow |
| `align` | `left`, `center`, `right`: horizontal |
| `valign` | `top`, `middle`, `bottom`: vertical |

In er and class the style (and `align`/`valign`) affects the header title; columns and members do not change. In a header fitted to its content, `valign` is barely noticeable. The icon of flow and architecture does not move: only the text.

`{ "id": "api", "title": "Core API", "textColor": "#7c3aed", "font": "serif", "fontSize": 16, "align": "right", "valign": "bottom" }`

### Shadow and rotation (`shadow`, `rotate`)

They apply to nodes of flow, architecture and state, entities of er, classes of class and free shapes (arrows do not accept them: it is a validation error). Without them the drawing stays as usual.

| Field | Values |
|---|---|
| `shadow` | `none` also removes the shadow set by the theme; `soft` soft; `deep` larger; `hard` offset and not blurred |
| `rotate` | degrees clockwise around the center of the box, -360 to 360. In MCP, `rotate` always saves a value from 0 to 360 (not including it) and removes the field if it ends at 0; the rest of the drawing does not move and locked nodes are not rotated |

With `"format": 2`, adjust the shadow with these fields. Without `shadow` they start from `soft`; with `shadow: "none"` they do nothing:

| Field | Values |
|---|---|
| `shadowColor` | a color |
| `shadowX`, `shadowY` | -64 to 64 pixels. With both at 0 and a color you get a halo |
| `shadowBlur` | 0 to 64 pixels |
| `shadowOpacity` | 0 to 1 |

The saved position and size are those of the box without rotation, and the shadow always falls to the same side even if the element is rotated. Zones, lanes and namespaces are not rotated; a composite state accepts `shadow`, but its `rotate` is not drawn.

`{ "id": "api", "title": "Core API", "shadow": "deep", "rotate": 30 }` · `{ "id": "api", "title": "Core API", "shadowColor": "#c33c00", "shadowX": 0, "shadowY": 0, "shadowBlur": 20 }`

### Free shapes (`shapes`)

Rectangles, ellipses, diamonds, texts and arrows drawn **on top** of any diagram type, in all outputs (SVG, PNG, PDF, HTML). Use them to mark a zone ("review this"), leave a note or point at something with an arrow. The drawing grows on its own so that they fit.

```json
"shapes": [
  { "id": "rev", "kind": "rect", "x": 618, "y": 238, "width": 472, "height": 80, "color": "amber", "group": "review" },
  { "id": "note", "kind": "text", "x": 1120, "y": 16, "width": 250, "text": "The ack goes after the COMMIT.", "color": "gray", "fill": true },
  { "id": "a1", "kind": "arrow", "x": 1180, "y": 70, "x2": 1098, "y2": 138, "color": "red", "text": "watch out" }
]
```

| Field | Use |
|---|---|
| `id` | unique among the shapes and different from the ids of the diagram |
| `kind` | `rect`, `ellipse`, `diamond`, `text`, `arrow`, `table`, `list`; also `triangle`, `right-triangle`, `pentagon`, `hexagon`, `octagon`, `star`, `cross`, `parallelogram`, `trapezoid`, `cloud`, `cylinder`, `cube`, `document`, `note`, `card`, `callout`, `callout-oval`, `callout-cloud`, `tape`, `heart`, `lightning`, `donut`, `no-symbol`, `frame`, `stick-figure`, `person`, `brace`, `bracket`, `swimlane`, `group-box`, `block-arrow`, `block-arrow-double`, `step`, `process-arrow`, `container`, `partial-rect`, `icon` (with `icon`) and, from UML, `subject`, `expansion-region`, `lifeline`, `activation`, `destroy`, `fragment`, `interaction-frame`, `gate`; with `"format": 3`, `chart` |
| `direction`, `sides`, `fixed` | `direction` (`right`, `left`, `up`, `down`) for those that point to a side; `sides` on `partial-rect`; `fixed` keeps the proportion |
| `x`, `y` | top left corner (on `arrow`, the start point) |
| `width`, `height` | size (> 0). Optional: if missing, it comes from the text |
| `x2`, `y2` | end point of the arrow (required on `arrow`) |
| `from`, `to` | only on `arrow`: id of the element it leaves from and of the one it reaches (a node, a zone, a task or another shape). That end sticks to the border of the element and follows it when it moves; `x, y` and `x2, y2` remain as a fallback. Deleting the element deletes the arrow |
| `exit`, `enter` | only on a stuck `arrow`: side of the element where it leaves and enters (`top`, `right`, `bottom`, `left`); without them it is chosen automatically |
| `route` | only on `arrow`: `ortho`, `curved` or `straight` (default) |
| `motion`, `speed`, `travel` | movement of the arrow (see **Connection movement**). On other shapes only `motion` applies, with `none` or an animation of the file |
| `line`, `weight` | line of the border or of the arrow: `solid`, `dashed`, `dotted`; `thin` (1), `normal` (1.5), `thick` (2.5) or, with `"format": 2`, a number from 0.5 to 24. The width of an arrow only changes with `"format": 2` |
| `opacity`, `class`, `dash` | with `"format": 2`: opacity from 0 to 1, named styles and your own dashes |
| `headSize` | only on `arrow`, with `"format": 2`: 0.5 to 4, multiplies the arrowhead |
| `shadow`, `shadowColor`…, `rotate` | on all but `arrow`: shadow, its details and rotation (see **Shadow and rotation**) |
| `text` | text; it wraps into lines like labels |
| `color` | without `color` it takes the theme one (brown); `teal`, `green`, `amber`, `red`, `gray`, `blue` — the theme palette; follows the style rules (amber = proposed, red = risk). Also a free color `#rrggbb` |
| `fill` | `true`: soft fill of the color. Default `false`: border only |
| `group` | shapes with the same group move together in the panel (Ctrl+G); a group can go inside another (`"card/buttons"`) and a double click enters it to pick a single shape |
| `chart`, `data` | with `"format": 3`, `chart` shape: chart type (`bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `donut`, `combo`, `scatter`, `radar`, `funnel`, `heatmap`) and data query `{ "from", "by"?, "sum"?, "count"?, "avg"?, "split"?, "x"?, "y"?, "color"?, "size"?, "max"?, "steps"?, "sort"?, "top"? }` (required); `text` is the title and `width`/`height` the box. It follows the rows of the dataset during the steps |
| `table`, `show`, `tableRows` | with `"format": 3`: live table of a dataset in a free shape (`tableRows` from 1 to 20; in `.oak` you write `rows: 3`) |

**Coordinates:** the same ones of the drawing that `positions` uses (SVG units, 1 = 1 px; the origin is the corner of the diagram area, without the title). In types without `positions` (gantt, chart, mindmap…) they are the coordinates of the generated SVG.

**Joining shapes in the panel:** every shape has the same controls as a node, in any diagram type. Hovering shows four dots: drag one to another element to join them. Selecting it shows the «+» buttons: they pick what comes next and leave it connected. Between two nodes a diagram connection is created; if one is a free shape, an arrow stuck to both. While you drag, the target lights up, shows its four dots and you see the exact arrow that will result: drop on a dot to fix the side it enters by, or in the center to let it be chosen automatically.

**Drawing elements:** in flow, architecture, er, class and state, the toolbar tools (rectangle, ellipse, diamond) create the diagram element with that look when it exists. With Alt, or when you enclose other elements, they draw a free shape.

### Comments (`comments`)

Notes pinned on the drawing, with replies, for reviewing in the panel. They are **not drawn** in any export.

```json
"comments": [
  { "id": "c1", "x": 1080, "y": 240, "on": "history", "by": "Ana", "at": "2026-12-14T10:00:00Z",
    "text": "Is the history part of this phase?", "resolved": false,
    "replies": [ { "by": "Luis", "at": "2026-12-14T11:30:00Z", "text": "In the next one." } ] }
]
```

- `on`: id of the element it sticks to (node, zone, task, shape…). It must exist. With `on`, the comment is placed at the top right corner of that element; without `on`, at `x`, `y`.
- `at`: ISO date and time. `resolved` (default `false`) and `replies` (default `[]`) are optional.

### Connections (`edges`)

`{ "from": "a", "to": "b", "label": "TCP 5432 · TLS", "kind": "flow" }`

| `kind` | Drawing | Use |
|---|---|---|
| `flow` (default) | solid, filled orange arrowhead | data in one direction |
| `both` | solid, two arrowheads | data in both directions |
| `ret` | gray dashed, open arrowhead | dependency / return / logs |
| `prop` | dark yellow dashed | proposed connection |
| `risk` | solid red | path with risk |
| `sync` | solid, filled arrowhead | UML synchronous call |
| `async` | solid, open arrowhead | UML asynchronous message |
| `plain` | line without arrowhead | association |

`kind` gives the default look; these optional fields override it one by one. They work on `edges` of flow and architecture and on `transitions` of state; on `relations` of er and class, all except `line` and `dash`:

| Field | Values | Default |
|---|---|---|
| `route` | `ortho` (straight segments at right angles), `curved` (smooth curve), `straight` (straight line between the borders) | `ortho` |
| `line` | `solid`, `dashed`, `dotted` | that of the `kind` (`ret` and `prop` = dashes) |
| `dash` | `[dash, gap, …]`: 2 to 6 numbers from 0.5 to 64; wins over `line` when both are present | |
| `weight` | `thin` (1), `normal` (1.4), `thick` (2.4) or a number from 0.5 to 24 | that of the `kind`; the arrowhead grows with the number |
| `color` | `teal`, `green`, `amber`, `red`, `gray`, `blue`, `#rrggbb` or a color of the file | that of the `kind`; the arrowhead takes the same color |
| `start`, `end` | the arrowheads: `none`, `arrow`, `open`, `triangle`, `triangle-filled`, `diamond`, `diamond-filled`, `circle`, `circle-filled`, `cross`, `slash`, `cf-one`, `cf-zero-one`, `cf-many`, `cf-zero-many` | those of the `kind` |
| `fromCard`, `toCard`, `fromRole`, `toRole` | text at each end (multiplicity and role) | |
| `headSize` | 0.5 to 4: multiplies the arrowhead | 1 |
| `opacity` | 0 to 1 | 1 |
| `class` | one or more styles of the file | |

`opacity`, `class`, `dash`, `headSize`, a numeric `weight`, a color with its own name and, in er and class, `color` and `weight` need `"format": 2`.

`{ "from": "ok", "to": "e", "label": "no", "kind": "risk", "route": "curved", "line": "dashed" }`

#### Connection movement (`motion`, `speed`, `travel`)

They apply to the connections of flow, architecture and state, to the relations of er and class and to free arrows. Without them the connection moves as the chosen animation says, as usual.

| Field | Values |
|---|---|
| `motion` | `none` (always still, also in the pulse animation), `dashes` (dashes that advance), `dot` (a dot that travels), `glow` (the line throbs) or, with `"format": 2`, the name of an animation of the file |
| `speed` | `slow`, `normal`, `fast` |
| `travel` | `forward` (normal), `back` (reversed) or `both` (goes and returns). It only counts with `motion` `dashes` or `dot`, or with `carry`. Needs `"format": 2` |
| `carry` | a packet of the file that always passes along the connection (not on free arrows). Needs `"format": 2` |
| `every` | how many milliseconds between `carry` packets: 200 to 60000; 1200 by default |

`{ "from": "api", "to": "db", "motion": "dot", "speed": "fast" }` · `{ "from": "api", "to": "db", "carry": "order", "every": 900 }`

On the same connection these are errors: `carry` with `motion: "dot"`, and `speed` with your own animation if there is no `carry`. With `carry`, `speed` changes the speed of the packet. If one comes from a style, what is written on the connection wins.

A connection with `motion` moves on its own in HTML and in animated outputs (SVG, GIF, WebP, WebM, MP4), with any animation or none: in `build` it starts once it has appeared and in `walkthrough` it dims with its step. `speed` without `motion` changes the speed of the movement set by the animation. In looping files the period is adjusted slightly so that the end matches the start; with `slow` the loop without animation lasts 4 s instead of 2, except for dashes. With reduced motion the drawing stays still and complete, and static outputs (SVG, PNG, PDF) do not change.

What never stops (`every` and the duration of your own animation) runs at the time you write, and a GIF or a video lasts until everything starts again together: about 2 seconds at least. If in 20 seconds the times do not meet on a whole frame, Oak changes them by 2 % at most so that the loop closes. If that is not enough, it tries the same up to 40 seconds and then up to 60. And if they would meet even later, it changes them as little as it can. With steps, or with a total duration written in `animate`, that duration rules and what never stops runs a bit faster or slower to fit in it, but the loop is never shorter than the slowest `every` or animation.

Labels are placed after all connections are routed: they do not cover nodes, other labels or (if there is room) the lines of other connections. The branches of a decision leave from different sides of the diamond when the side toward the target is already taken. What of this look passes to Mermaid and what comes back: see **Styles in Mermaid**.

## Animation (`animate`, `motions`, `packets`, `icons`)

`animate` holds the script of the playback, in any diagram type. With it, animated outputs (SVG, GIF, WebP, WebM, MP4) tell the story step by step; HTML too, if the steps have actions. Everything that follows, except `animate` with steps of `ids`, needs `"format": 2`; the new actions and the fields of a packet need `"format": 3` (see **Data, bodies and views (format 3)**).

```json
{
  "type": "architecture", "format": 2, "title": "Purchase",
  "colors": { "ready": "#2f7d4f" },
  "motions": { "heartbeat": { "durationMs": 600, "frames": [ { "at": 0, "scale": 1 }, { "at": 50, "scale": 1.1, "ease": "out" }, { "at": 100, "scale": 1 } ] } },
  "packets": { "order": { "label": "Order", "color": "amber", "shape": "pill", "size": 20, "trail": true }, "receipt": { "color": "ready" } },
  "nodes": [ { "id": "app", "title": "App" }, { "id": "api", "title": "API" }, { "id": "db", "title": "Orders" } ],
  "edges": [ { "from": "app", "to": "api", "label": "Pays" }, { "from": "api", "to": "db", "label": "Saves" } ],
  "animate": { "preset": "scene", "loop": true, "steps": [
    { "label": "The order leaves", "actions": [
      { "do": "send", "packet": "order", "path": ["app", "api"], "overMs": 1000, "then": [
        { "do": "play", "motion": "heartbeat", "on": "api" },
        { "do": "send", "packet": "order", "path": ["api", "db"], "overMs": 800, "then": [
          { "do": "set", "on": "db", "look": { "fill": "#e3f4e1", "stroke": "ready" }, "overMs": 300 }
        ] }
      ] }
    ] },
    { "label": "The receipt comes back", "holdMs": 2500, "actions": [
      { "do": "send", "packet": "receipt", "path": ["db", "api", "app"] }
    ] }
  ] }
}
```

- `animate`: `preset`, `durationMs` (the whole loop; stretches or shrinks everything equally), `loop` (default `true`) and `steps`.
- `preset`: `build` (elements appear and accumulate), `walkthrough` (one step highlighted and the rest dimmed), `pulse` (everything visible and the connections running; it does not run actions) and `scene` (everything visible and only the actions move; it is the one used if there are actions and you name none).
- Step: `ids`, `edges` (`[{ "from", "to" }]`), `label` (the text under the drawing), `holdMs` and `actions`. It has at least `ids`, `actions` or `label`. With actions it lasts until the last one ends, or `holdMs` if that is longer.

**Your own animation** (`motions`): `durationMs` from 100 to 60000 and 1 to 20 `frames` in order, with `at` from 0 to 100. `ease` says how that point is reached: `linear`, `in`, `out`, `smooth` (default), `back` (overshoots a bit and returns) or four numbers `[x1, y1, x2, y2]`, with x from 0 to 1 and y from -2 to 3. Use it always, with `"motion": "heartbeat"` on a piece or in a style, or at one moment, with the `play` action. With `"format": 3`, `burst` (4 to 40) shoots sparks from the center of the piece, and the points accept `scaleX` and `scaleY` (-4 to 4, they multiply `scale`).

What each piece can change, in an animation and in `set`:

| Piece | Properties |
|---|---|
| Box | `scale` (0 to 4), `scaleX` and `scaleY` (-4 to 4), `rotate`, `x`, `y`, `opacity`, `weight`, `radius`, `fill`, `stroke`, `textColor`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`; only in `set`, all at once: `shadow`, `dash`, `line`, `fillTo` |
| Free shape | the same, with `color` instead of `fill`, `stroke` and `textColor`, and without `fillTo` |
| Connection and free arrow | `opacity`, `color`, `weight`; only in `set`, all at once: `dash`, `line` (not in er and class) |
| Zone, lane, namespace | `opacity` |

**Packet** (`packets`), all optional: `label`, `icon`, `color`, `textColor`, `size` (6 to 64; 14 by default), `shape` (`circle` by default, `square`, `diamond`, `hexagon`, `pill`, or `none` to leave only the icon) and `trail` (leaves a wake). With `"format": 3` also `fields` (up to 12 `{ name, value, private? }`), `open` (`arrive` | `always`), `headers` and `body` (a `body` of the file). A `private` field is drawn as `•••` and its value never goes in the SVG.

**Your own icon** (`icons`): name → the text of a `.svg`. Use it with `"icon": "own:name"` on boxes and packets. When drawing, only shapes and gradients remain. If a catalog icon does the job, prefer it.

**Actions** (`actions`). Those in the same list start together; those in `then` start when theirs ends, that is, when the packet arrives:

| `do` | Own fields | Does |
|---|---|---|
| `send` | `packet`, `path` (2 to 13 ids), `count` (1), `everyMs` (200), `ease` | the packet travels along those connections; with `count`, `then` waits for the last one |
| `play` | `motion`, `on`, `times` (1) | plays an animation; `overMs` is one repetition |
| `set` | `on`, `look`, `ease`; with `"format": 3`, `metrics` | changes the look until the end of the loop; `metrics` gives values to the gauges of the box |
| `show`, `hide` | `on` (a **list**), `with`, `ease` | shows or hides |
| `count` | `on`, `from`, `to`, `before`, `after`, `with` (`up`, `wheel`, `jump`), `ease` | counts the number in the title of a box or shape; 1200 ms |
| `write` | `on`, `text`, `part` (`title` \| `subtitle`), `with` (`fade`, `type`, `flip`) | changes the subtitle, the title or the text of a shape; 500 ms |
| `camera` | `to` or `follow` (only one), `zoom` (1 to 4; 1.6), `cut`, `ease` | focuses a piece, the whole diagram or follows a packet; 800 ms |
| `insert`, `update`, `delete` | `data`, `row` / `key`, `cells` (`update`) | adds, changes or removes rows of a dataset |
| `select` | `data`, `where` | marks the rows that match and dims the rest until the next step |
| `data` | `packet`, `title`, `fields` | changes the title and fields of a packet; `null` removes a field |
| `value` | `data` (a datum of the scenario), `to` | changes that datum and its label; in `taps`, those of the scenario just seen; 400 ms. Does not go in `animate` |

- All accept `overMs`, `delayMs` and `then`. Without `overMs`: `send`, 900 per segment; `play`, the duration of the animation; `set`, 250; `show` and `hide`, 400; `count`, 1200; `write`, 500; `camera`, 800; `value`, 400.
- `on` is an id or `{ "from": "a", "to": "b" }`; in `show` and `hide`, a list of them.
- `with`: `fade` (default), `grow`, `draw` (connections only), `slide-left`, `slide-right`, `slide-up`, `slide-down`. On connections, free arrows, zones, lanes and namespaces, `grow` and the `slide-…` ones look like `fade`. A piece whose first action is `show` starts hidden. A connection that no `show` or `hide` names goes along with its two boxes: it is drawn with the last one that appears (or with the first `send` that runs along it) and leaves with the first one that hides; a `set` of its `opacity` leaves it in your hands.
- `a -> b` is the first connection in that direction; if there is none, the first one in reverse.
- **`sequence` messages** (with `"format": 3`): send number n from `a` to `b` takes message number n from `a` to `b`, also inside blocks. Sends are counted by their start time and, on a tie, by the order of the file; after the last one it goes back to the first. Each segment of a path counts for its own pair and `count` is a single send. If there are no messages in that direction, those of the other one are used, in reverse. Each loop, scenario and tap counts from the first one. `play`, `set`, `show` and `hide` on `a -> b` name the first message.
- If two things change the same property, you see, from weakest to strongest: the look, the continuous animation, `set` and `show`, and `play` while it lasts.
- Maximums: 200 actions in 8 levels, 60 packets at a time, 60 seconds per loop and 600 in `count` and `times`; `x` and `y` from -4000 to 4000, `rotate` from -3600 to 3600 and `scaleX`/`scaleY` from -4 to 4 in an animation or in `set`; `burst` from 4 to 40; 100 animations, 100 packets and 40 icons per file (32 KB each, 256 KB total). The data limits are in `docs/DSL.md`.

PNG, PDF and the static SVG show the complete drawing, before the first action and without packets. With `"format": 3`, charts, tables and gauges show their initial data, `heat` the last moment, the trace in full, and scenarios and taps nothing. The rules in more detail and the same examples in text are in `docs/DSL.md`.

## Data, bodies and views (format 3)

Needs `"format": 3` at the root. It brings everything in `format 2` plus the fields below. The text syntax, the limits and the `.oak` examples are in `docs/DSL.md`.

| Field | Type | Use |
|---|---|---|
| `datasets` | object | `id` → `{ title?, columns: [{ name, type }], rows: (string \| number \| boolean \| null)[][] }`. Types `text`, `number`, `bool`; the first column is the key. Up to 20 datasets, 30 columns and 500 rows |
| `bodies` | object | `id` → `{ format, type?, title?, text }`; formats `json xml yaml csv form multipart sql graphql text`; up to 100 of 64 KB |
| `scenarios` | list | `[{ id, title?, expect?, data?, seen?, steps }]`: steps like those of `animate`, they run in the player; up to 20. `data` holds the values it starts with (`{ "stock": 3 }`) and `seen` says where each one is seen: `{ "on": "db" }`, in a label of that box, or `{ "travels": true }`, with the packets; with no place, only in the note. They change with the `value` action |
| `taps` | list | `[{ on, hint?, actions }]`: actions on tapping a piece; `hint`: `ring`, `hand` or `none`; one per piece |
| `traces` | list | `[{ title, limitMs?, calls: [{ from, to, calls? }] }]`: bars under the drawing with latencies of the connections (`latencyMs`); up to 200 calls and 20 levels |
| `heat` | object | `{ metric, data, on, time?, max? }`: paints the boxes by a column; with `time`, a slider of moments; the static image shows the last one |

New fields on elements:

- Architecture node: `endpoints: [{ id, method, path, status?, body?, note? }]` (up to 12; methods `GET POST PUT PATCH DELETE HEAD OPTIONS WS GRPC EVENT`); `table`, `show` (list of columns) and `rows` (1 to 20) for a live table; `meter`, `meterAs` (`bar`, `dial`, `line`, `number`), `value`, `warn`, `crit`, `max`, `unit` for a gauge.
- Connection or message: `latencyMs` (0 to 3600000), `body` (name of a body).
- Chart: `data` (query) or `points` / `matrix`; new kinds `combo`, `scatter`, `radar`, `funnel` and `heatmap` (see **Chart**).
- Free shape: `kind: "chart"` with `chart` and `data`; on a common shape, `table` and `tableRows`.

```json
{
  "type": "architecture", "format": 3, "title": "Orders",
  "datasets": {
    "orders": {
      "title": "Test orders",
      "columns": [ { "name": "id", "type": "number" }, { "name": "product", "type": "text" }, { "name": "status", "type": "text" }, { "name": "total", "type": "number" } ],
      "rows": [ [1001, "Sneakers", "paid", 45990], [1002, "T-shirt", "pending", 12990] ]
    },
    "cpu_day": { "columns": [ { "name": "service", "type": "text" }, { "name": "cpu", "type": "number" } ], "rows": [ ["api", 40] ] }
  },
  "bodies": { "order": { "format": "json", "type": "application/json", "text": "{\"id\": 1001}" } },
  "packets": { "post": { "label": "POST /orders", "open": "arrive", "fields": [ { "name": "product", "value": "Sneakers" }, { "name": "token", "value": "tok_9f2", "private": true } ], "body": "order" } },
  "nodes": [
    { "id": "api", "title": "API", "endpoints": [ { "id": "create", "method": "POST", "path": "/orders", "status": 201, "body": "order" } ], "table": "orders", "show": ["id", "product", "status", "total"], "rows": 6, "meter": "cpu", "meterAs": "bar", "value": 40, "warn": 70, "crit": 85, "max": 100, "unit": "%" },
    { "id": "db", "title": "Orders" }
  ],
  "edges": [ { "from": "api", "to": "db", "latencyMs": 20, "body": "order" } ],
  "taps": [ { "on": "api", "hint": "ring", "actions": [ { "do": "count", "on": "api", "from": 0, "to": 12 }, { "do": "camera", "to": "db", "zoom": 1.6 } ] } ],
  "scenarios": [ { "id": "normal", "title": "Normal purchase", "expect": 201, "data": { "stock": 3 }, "seen": { "stock": { "on": "db" } }, "steps": [ { "label": "Purchase", "actions": [ { "do": "send", "packet": "post", "path": ["api", "db"], "then": [ { "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 } }, { "do": "value", "data": "stock", "to": 2 } ] } ] } ] } ],
  "traces": [ { "title": "POST /orders", "limitMs": 250, "calls": [ { "from": "api", "to": "db" } ] } ],
  "heat": { "metric": "cpu", "data": "cpu_day", "on": "service", "max": 100 }
}
```

The body viewer masks values with private names (`correo`, `mail`, `token`, `clave`, `password`, `contraseña`, `tarjeta`, `secret`, `rut`, `pass`, `cvv`), with a button to show them. The file keeps what was written.

## Reuse and share (format 4)

Needs `"format": 4` at the root, which includes everything in `format 3`. The text syntax and the rules are in `docs/DSL.md`, in **Reuse and share (format 4)**.

| Field | Type | Notes |
|---|---|---|
| `values` | object | name → text. Used as `{{name}}` in titles and labels |
| `templates` | object | name → fields of a box, except `id`, `x`, `y` and `locked`. The box takes it with `as`, and what the box says wins |
| `transitions` | object | name → `{ durationMs, frames }`, the points of an entrance. Used in `with` of `show` and `hide`. In a `state` diagram that name belongs to its connections: there, define it at the root of a document of pages or in a package |
| `effects` | object | name → `{ actions }`, with `"target"` in place of the piece. Used with the action `{ "do": "run", "effect", "on", "delayMs"? }` |
| `packages` | object | `owner/name` → the whole copy of a package: `version`, `order`, `title?`, `author?`, `license?`, `hash?` and its definitions. Do not change it by hand |
| `class` in a `.name` style | text | the style it starts from, up to 4 levels |

```json
{
  "type": "architecture", "format": 4, "title": "Payments of {{company}}",
  "values": { "company": "Acme" },
  "styles": { ".base": { "order": 1, "radius": 10 }, ".critical": { "order": 2, "class": "base", "weight": 3 } },
  "templates": { "service": { "tech": "nestjs", "class": "critical" } },
  "transitions": { "drop": { "durationMs": 500, "frames": [{ "at": 0, "y": -60, "opacity": 0 }] } },
  "effects": { "alert": { "actions": [{ "do": "set", "on": "target", "look": { "stroke": "red", "glow": 12 } }] } },
  "nodes": [{ "id": "api", "title": "API", "as": "service" }, { "id": "db", "title": "Database", "tech": "postgres" }],
  "edges": [{ "from": "api", "to": "db" }],
  "animate": { "preset": "scene", "steps": [{ "actions": [{ "do": "show", "on": ["api"], "with": "drop", "then": [{ "do": "run", "effect": "alert", "on": "api" }] }] }] }
}
```

### Elements (format 6)

With `"format": 6`, a template says what is inside its boxes (`parts`), and the box fills it in. It works in `architecture`, `flow`, `state` and `class`.

```json
{
  "type": "architecture", "format": 6,
  "templates": { "service": { "w": 210, "h": 92, "parts": {
    "title": { "kind": "text", "at": "top-left", "x": 12, "y": 12 },
    "version": { "kind": "text", "at": "top-right", "x": 12, "y": 14, "size": 10 },
    "health": { "kind": "status", "at": "bottom-right", "x": 13, "y": 12 },
    "sql": { "kind": "port", "side": "right" }
  } } },
  "nodes": [{ "id": "payments", "title": "Payments", "as": "service", "parts": { "version": "v2.1", "health": "warn" } }, { "id": "db", "title": "Database" }],
  "edges": [{ "from": "payments.sql", "to": "db" }]
}
```

Each part has `kind`: `text`, `icon`, `figure`, `line`, `status` or `port`. `title`, `sub` and `icon` show what the box already says. A connection ends at a port with `box.port`. Up to 24 parts and 16 ports.

## 1. Flow (`type: "flow"`) — UML activity

```json
{
  "type": "flow", "title": "Ingestion", "aspect": 2.4,
  "lanes": [ { "id": "core", "title": "Core ingest", "nodes": ["s", "parse", "ok", "save", "e"] } ],
  "nodes": [
    { "id": "s", "kind": "start" },
    { "id": "parse", "label": "Parse + validate", "sub": "zod" },
    { "id": "ok", "kind": "decision", "label": "Valid?" },
    { "id": "save", "label": "Save", "status": "exist", "icon": "db" },
    { "id": "e", "kind": "end" }
  ],
  "edges": [
    { "from": "s", "to": "parse" }, { "from": "parse", "to": "ok" },
    { "from": "ok", "to": "save", "label": "yes" }, { "from": "ok", "to": "e", "label": "no" },
    { "from": "save", "to": "e" }
  ]
}
```

- `kind`: `start`, `end`, `action` (default), `decision` (diamond with text), `fork` (bar), `note`. Also `terminator`, `data`, `document`, `multi-document`, `predefined`, `database`, `manual-input`, `manual-operation`, `preparation`, `connector`, `off-page`, `delay`, `display`, `annotation`, `loop-limit`, `internal-storage`, `stored-data`, `direct-data`, `sequential-data`, `sort`, `collate`, `merge`, `extract`, `or`, `summing-junction`, `punched-card`, `paper-tape`, `parallel-mode`; DFD (`dfd-process`, `dfd-external`, `dfd-store`); UML (`call-behavior`, `object-node`, `pin`, `send-signal`, `accept-event`, `accept-time`, `flow-final`) and BPMN (`bpmn-task`, `bpmn-subprocess`, `bpmn-call`, `bpmn-event`, `bpmn-gateway`, `bpmn-data-object`, `bpmn-data-store`, with its signal in `marker`: `user`, `service`, `start`, `end`, `exclusive`, `parallel`…).
- `label`, `sub` (small line), `icon`, `status` (`exist` → IMPLEMENTED tag, `open` → OPEN, `prop` → dotted amber box, `risk` → red box).
- Labels that leave a decision are written as a guard: `"yes"` → `[yes]`.
- `lanes`: with `direction: "right"` they stack one under the other; arrows between lanes route themselves through the space between them. Nodes without a lane go in an untitled strip at the top.

## 2. Architecture (`type: "architecture"`) — context / deployment / C4

```json
{
  "type": "architecture", "title": "Deployment",
  "zones": [
    { "id": "gcp", "title": "GCP · private VPC", "kind": "gcp",
      "nodes": [ { "id": "sql", "title": "Cloud SQL · PostgreSQL 18", "stereotype": "«cloud service»", "icon": "db", "box3d": true, "lines": ["Private IP", "a single instance"] } ],
      "zones": [ { "id": "run", "title": "Cloud Run", "note": "«execution environment»", "nodes": [ { "id": "api", "title": "Core API", "icon": "api", "status": "exist" } ] } ] },
    { "id": "store", "title": "Store", "kind": "store", "nodes": [ { "id": "scale", "title": "Scale", "icon": "scale", "box3d": true } ] }
  ],
  "nodes": [ { "id": "src", "title": "Source (PMM)", "variant": "ext" } ],
  "edges": [ { "from": "src", "to": "api" }, { "from": "sql", "to": "api", "label": "TCP 5432 · reads" }, { "from": "api", "to": "scale", "kind": "both" } ]
}
```

- Node: `title`, `stereotype` («device», «VM»…), `lines` (small text), `icon`, `variant`, `box3d` (3D node of a UML deployment), `status` (tag in the corner), `width` (fixes the width).
- `variant`: `default` (white, blue border), `soft` (gray), `dark` (blue header, white text), `ext` (external, dotted gray border), `prop` (dotted amber), `risk` (red).
- Zones (`zones`, can be nested): `kind` = `gcp` (very light orange), `country` (beige, corporate network / datacenter), `store` (light green, store), `plain` (border only). `note` = subtitle of the zone.
- C4: the node takes `kind` (`box`, `person`, `external-person`, `system`, `external-system`, `container`, `component`, `database`, `queue`, `webapp`, `mobile`) and the zone too (`boundary`, `enterprise-boundary`, `system-boundary`, `container-boundary`, `deployment-node`).
- Arrows can connect nodes of different zones.
- Code maps (`discover` builds them): the node has `source` (repo folder, `src/render`, or external package, `dep:postgres`) and the connection has `evidence` (`["src/cli.ts:12", …]`, the lines that prove it). On mouse hover, the SVG shows the path and the evidence. `drift` compares by `source`: nodes without `source` are yours and are not compared.

## 3. Gantt (`type: "gantt"`) — cascading plan

```json
{
  "type": "gantt", "title": "Plan", "today": "2026-12-01", "workdays": false,
  "sections": [
    { "title": "Analysis", "tasks": [
      { "id": "req", "name": "Requirements", "start": "2026-11-02", "duration": "2w", "status": "done", "owner": "Architecture" },
      { "id": "des", "name": "Design", "after": "req", "duration": "10d", "status": "active", "progress": 60 },
      { "id": "m1", "name": "Design approved", "after": "des", "milestone": true }
    ] },
    { "title": "Construction", "color": "blue", "tasks": [
      { "id": "api", "name": "API", "after": "m1", "lag": "2d", "duration": "3w", "label": "v1" }
    ] }
  ],
  "holidays": ["2026-12-25"], "summaries": true, "critical": true, "workload": true,
  "markers": [{ "date": "2026-12-31", "label": "Year end", "color": "amber" }],
  "baseline": { "api": { "start": "2026-12-07", "end": "2026-12-25" } }
}
```

- Task: `start` (YYYY-MM-DD) **or** `after` (id or list of ids: it starts the day after the last one ends). Duration with `duration` (`5d`, `2w`) **or** `end` (inclusive). `milestone: true` = diamond.
- `status`: `planned` (brown), `active` (outline + fill according to `progress`), `done` (orange), `prop` (dotted dark yellow), `risk` (red).
- `today` draws the "Today" line. `workdays: true` counts only Monday to Friday. `scale`: `auto` | `day` | `week` | `month`.
- Dependencies (`after`) are drawn as gray arrows.
- `holidays`: list of holidays (`["2026-12-25", "2027-01-01"]`). They do not count in durations (with or without `workdays`), no task starts on one and they are shaded on the timeline.
- `color` on a section or on a task (the task wins): `teal` | `green` | `amber` | `red` | `gray` | `blue`. It tints the bar, the milestone and the arrows that leave the task; `status` still decides the style (fill, outline, dotted). The legend adds one sample for each section with a color.
- `markers`: vertical lines with a label, like "Today": `[{ "date": "2027-02-26", "label": "Rollout limit", "color": "amber" }]` (`color` defaults to `red`). The scale is extended to show them.
- `summaries: true` draws in the row of each section a summary bar from its first start to its last end, in the color of the section.
- `critical: true` marks the critical path: tasks with no slack before the end of the plan (red outline) and the arrows between them (red). A task with an explicit `start` later than the end of its predecessors gives them slack.
- `label` on a task: short text on the bar (or beside it if it does not fit). `barText` chooses what is written: `label` (default, only tasks with `label`), `owner`, `name` or `none`.
- `lag` on a task with `after`: wait after the end of the last predecessor (`2d`, `1w`), counted like a duration (working days with `workdays` or holidays). `0d` changes nothing. The critical path takes it into account.
- `collapsed: true` on a section: hides its tasks and draws only its summary bar (even if `summaries` is `false`), with ▸ and the number of tasks. Arrows from or to its tasks reach that bar; dates, critical path and scale still use all the tasks.
- `baseline`: agreed dates by task id, `{ "api": { "start": "2026-12-07", "end": "2026-12-18" } }` (inclusive; a milestone uses `start` = `end` = its date). A thin gray bar is drawn under the task and the delay in working days (`+3d` in red, `−2d` in green if it was early). Ids that are not tasks are ignored. The scale is extended to show it.
- `workload: true` adds at the end "Workload per person": one row for each `owner` (in order of appearance) with how many of their tasks (without milestones) overlap on each day, week or month of the scale: 1 gray, 2 amber, 3 or more red.

## 4. Sequence (`type: "sequence"`) — UML

```json
{
  "type": "sequence", "title": "Login", "autonumber": true,
  "participants": [
    { "id": "u", "label": "Customer", "kind": "actor" },
    { "id": "api", "tech": "nestjs" },
    { "id": "db", "tech": "postgres", "kind": "database" }
  ],
  "steps": [
    { "from": "u", "to": "api", "label": "POST /login", "activate": true },
    { "from": "api", "to": "db", "label": "SELECT user" },
    { "block": "alt", "label": "correct password",
      "steps": [ { "from": "api", "to": "u", "label": "200 + JWT", "kind": "reply", "deactivate": true } ],
      "else": [ { "label": "wrong password", "steps": [ { "from": "api", "to": "u", "label": "401", "kind": "reply", "deactivate": true } ] } ] },
    { "note": "The JWT lasts 15 min", "over": ["u", "api"] }
  ]
}
```

- Participant `kind`: `participant` (default), `actor`, `service`, `database`, `queue`, `external`. `tech` or `icon` set the icon.
- Message `kind`: `sync` (default), `async`, `reply` (dotted), `create`, `destroy`. `activate` / `deactivate` draw the activation bar.
- Steps: message, note (`note`, `over` with 1–2 ids, `side`: `over` | `left` | `right`), separator (`divider`) and blocks (`block`: `loop`, `alt`, `opt`, `par`, `critical`, `break`, with optional `else`). Blocks can be nested.

## 5. Entity–relationship (`type: "er"`)

```json
{
  "type": "er", "title": "Orders",
  "entities": [
    { "id": "customer", "columns": [ { "name": "id", "type": "uuid", "key": "pk" }, { "name": "email", "type": "text", "key": "uk" } ] },
    { "id": "order", "columns": [ { "name": "id", "type": "uuid", "key": "pk" }, { "name": "customer_id", "type": "uuid", "key": "fk" }, { "name": "note", "type": "text", "nullable": true } ] }
  ],
  "relations": [ { "from": "customer", "to": "order", "label": "places", "fromCard": "one", "toCard": "zero-many", "fromColumns": ["id"], "toColumns": ["customer_id"] } ]
}
```

- Entity `kind`: `entity` (default), `view`, `routine`; and in Chen notation `weak-entity`, `associative`, `attribute`, `key-attribute`, `multivalued`, `derived`, `relationship`, `identifying-relationship`.
- Entity: `id` is the name of the table in SQL; `label` is the optional visible name. In ER, the ids that the editor generates use `_` (`order_customer`, `entity_2`); existing ids are not rewritten. An id with a dot is `schema.table` (`sales.orders`).
- Column: `name`, `type`, `key` (`pk`, `fk`, `uk`), `nullable`, `note`.
- Cardinality (crow's foot): `one`, `zero-one`, `many`, `zero-many`. `identifying: true` = solid line; otherwise dotted.
- Relation: `from`, `to`, `label`, `fromCard`, `toCard`, `identifying` and, optional, `fromColumns` / `toColumns` (same number of columns; `fromColumns[i]` of `from` pairs with `toColumns[i]` of `to`). The many side holds the foreign key. A relation with these columns is *linked*; without them, the SQL infers the key by name. A relation is one foreign key: there can be several between the same two entities (for example, billing and shipping address). In N:N they have no columns: the SQL creates a join table.
- In the panel, the **Foreign key** section of a relation lets you **Link automatically**, choose the columns of each side (`+ Column` for a composite key) or **Remove link**. `connect` in ER links the relation or adds the missing FK column; a second relation between the same tables needs a free `fk` column or explicit `fromColumns` / `toColumns`. `relation_key` does the same in the editor and in MCP.
- You can drag in the panel: positions go in `positions`, as in architecture.

### Export ER to SQL and read a database

- **ER → SQL**: `open-arch-kit convert model.json --to sql --dialect postgres|mysql|mariadb|sqlite|sqlserver [--out schema.sql]` or the MCP tool `convert`. Only `er` diagrams are converted; the default dialect is `postgres`. In the panel, the SQL section of **Export** offers **Copy SQL** or **Download .sql** (`<name>.<dialect>.sql`) in the 5 dialects and remembers the last one chosen. A column type that does not have the shape of an SQL type (`varchar(80)`, `numeric(12,2)[]`, `enum('a','b')`) is not written: the default type is used and there is a warning.
- A linked relation is exported with its exact key (`fromColumns` / `toColumns`, even if the referenced columns are not the `pk`); if it names columns or entities that do not exist, this is reported and it is treated as unlinked. An unlinked relation infers the key by name and adds the missing columns with a warning. 1:1 relations add the `unique` constraint; N:N relations create a join table. An id with a dot is written qualified: `sales.orders` → `"sales"."orders"`.
- **Database → ER**: `open-arch-kit discover-db --url-env DATABASE_URL --out docs/db.oak` (or `.json`) or `--sqlite data/store.db`; it accepts `--schema` (repeatable), `--tables a,b`, `--dialect` and `--timeout <seconds>` (how long to wait for the database in total, 15 by default; raise it if the database is large or slow). With `--full` (off by default) it also reads indexes, views, procedures and functions, checks, triggers and column details, and writes a text report (in English) to stderr; stdout still carries only the diagram. The report is cut at about 40,000 characters and says how much was left out. The bodies of views, routines and triggers are only read to know what they use and are never stored. A MySQL 8 on another computer needs `?ssl-mode=VERIFY_IDENTITY` at the end of the URL (or `REQUIRED` if its certificate is its own). It prints the masked source, the number of tables and relations and the warnings; the name of the diagram comes from the name of the database. The MCP tool `discover_database` accepts `urlEnv`, `sqlitePath`, `dialect`, `schemas`, `tables`, `timeoutSeconds`, `full` (adds the report before the diagram) and optional `outPath` (`.oak` or `.json`), and returns the ER diagram, the summary and the warnings. Each foreign key of the catalog produces a relation with its columns in `fromColumns` / `toColumns` (N:N relations and relations without columns stay one per pair); if it cannot name the referenced columns, it stays unlinked.
- **Local web panel**: the database import dialog uses the local route `POST /api/discover-db` with `{ url?, sqlitePath?, dialect?, schemas?, tables?, full?, timeoutSeconds? }` (`full` is the checkbox of the dialog to draw indexes, views and procedures), which returns `{ text, name, dialect, warnings }`. That route does not exist on the cloud server.
- **Security**: the connection URL carries a password. It is not logged, not written to disk, does not appear in error messages or in tool results, and is not sent to the model; it is masked as `user:***@host`. Prefer `--url-env` / `urlEnv` (name of the environment variable): `--url` stays in the shell history. Introspection reads only metadata (`information_schema`, `pg_catalog`, `sys.*`, `PRAGMA`), never table data, and uses read-only sessions where the driver allows it (PostgreSQL read-only, MySQL/MariaDB `START TRANSACTION READ ONLY`, SQLite `readOnly`). The MCP tool `discover_database` has no `url` argument. The PostgreSQL, MySQL/MariaDB and SQL Server drivers are optional (`npm i pg mysql2 mssql`); SQLite uses `node:sqlite` (Node 22.5+).

## 6. Classes (`type: "class"`) — UML

```json
{
  "type": "class", "title": "Domain",
  "classes": [
    { "id": "Repo", "stereotype": "interface", "methods": ["+save(o: Order): void"] },
    { "id": "OrderRepo", "attributes": ["-db: Pool"], "methods": ["+save(o: Order): void"] },
    { "id": "Order", "attributes": ["+id: string", "+total: number"] }
  ],
  "relations": [
    { "from": "OrderRepo", "to": "Repo", "kind": "implementation" },
    { "from": "OrderRepo", "to": "Order", "kind": "dependency", "label": "uses" }
  ],
  "namespaces": [ { "id": "infra", "title": "infrastructure", "classes": ["OrderRepo"] } ]
}
```

- Members as UML text: `+` public, `-` private, `#` protected, `~` package.
- Relation `kind`: `inheritance`, `implementation`, `composition`, `aggregation`, `association` (default), `dependency`, `directed-association`, `usage`, `include`, `extend`, `anchor`. `fromCard` / `toCard` = multiplicity ("1", "0..*"); `fromRole` / `toRole`, the role.
- Class `kind`: `class` (default), `object`, `package`, `component` (with `ports`: `provided`, `required`, `both`), `node`, `actor`, `usecase`, `note`, `artifact`, `device`, `execution-environment`, `provided-interface`, `required-interface`.
- Direction: in `inheritance` / `implementation`, `from` = child and `to` = parent or interface. In `composition` / `aggregation`, `from` = the whole (it carries the diamond) and `to` = the part. Same as Mermaid: `Car *-- Wheel`.

## 7. States (`type: "state"`) — UML state machine

```json
{
  "type": "state", "title": "Order",
  "states": [
    { "id": "ini", "kind": "start" },
    { "id": "pending", "label": "Pending" },
    { "id": "payment", "label": "In payment", "states": [
      { "id": "p0", "kind": "start" }, { "id": "authorize", "label": "Authorizing", "do": "call PSP" }, { "id": "ok", "kind": "choice" }
    ] },
    { "id": "paid", "label": "Paid", "entry": "issue receipt" },
    { "id": "fin", "kind": "end" }
  ],
  "transitions": [
    { "from": "ini", "to": "pending" }, { "from": "pending", "to": "payment", "label": "pay" },
    { "from": "p0", "to": "authorize" }, { "from": "authorize", "to": "ok" },
    { "from": "ok", "to": "paid", "label": "[approved]" }, { "from": "ok", "to": "pending", "label": "[rejected]" },
    { "from": "paid", "to": "fin" }
  ]
}
```

- State `kind`: `state` (default), `start`, `end`, `choice`, `fork`, `join`, `history`, `junction`, `deep-history`, `entry-point`, `exit-point`, `terminate`. `entry`, `exit`, `do` = internal activities. Nested `states` = composite state.
- You can drag in the panel (`positions`).

## 8. Mind map (`type: "mindmap"`)

```json
{
  "type": "mindmap", "title": "Pricing platform", "layout": "both",
  "root": { "label": "Prices", "children": [
    { "label": "Sources", "children": [ { "label": "ERP", "tech": "erp" }, { "label": "Competitors" } ] },
    { "label": "Risks", "status": "risk", "children": [ { "label": "Late data", "note": "SLA 6 h" } ] }
  ] }
}
```

- Node: `label`, `tech` / `icon`, `note`, `status`, `children`. `layout`: `both` (branches on both sides, default) or `right`.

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

- Actions as in Mermaid `gitGraph`: `commit` (`message`, `id`, `tag`, `kind`: `normal` | `highlight` | `reverse`), `branch`, `checkout`, `merge` (`tag`, `id`), `cherry-pick` (`id`). `direction: "down"` = vertical.

## 10. Chart (`type: "chart"`)

```json
{
  "type": "chart", "title": "Sales per month", "kind": "bar", "unit": "MM$",
  "categories": ["Jan", "Feb", "Mar"],
  "series": [ { "name": "Actual", "values": [120, 135, 150] }, { "name": "Target", "values": [130, 140, 150], "status": "prop" } ]
}
```

- `kind`: `bar`, `hbar`, `stacked`, `line`, `area`, `pie`, `donut` and, with `"format": 3`, `combo`, `scatter`, `radar`, `funnel`, `heatmap`. Pie and donut use the first series; with `"format": 3` they have at most 6 parts counting «Other» (the 5 largest and the rest), percentages that add up to 100 and the total in the hole of the donut.
- `unit` (suffix), `yMin` / `yMax`, `showValues` (default `true`). A series with `status: "prop"` = projection.
- With `"format": 3`: `combo` draws bars and a line with the cumulative value in two panels with a single x axis (never two y axes); `scatter` uses `points: [{ x, y, group?, size?, label? }]`, with one shape and color for each group; `radar` draws 3 to 8 axes (negative values as 0); `funnel` draws the first series with the percentage of the start and what was lost; `heatmap` uses `matrix: { x, y, values }` (or `categories` and `series`). Lines and areas need an ordered axis (number or date) or they warn.
- `data`: query on a `dataset` of the file: `{ "from", "by"?, "sum"?, "count"?, "avg"?, "split"?, "x"?, "y"?, "color"?, "size"?, "max"?, "steps"?, "sort"?, "top"? }`. Without `sum` or `avg` it counts rows; a `null` in numbers is skipped; `sort` is `value` or `name`; `top` groups the rest into «Other». With `data` there are no `categories`, `series`, `points` or `matrix`.

```json
{
  "type": "chart", "format": 3, "title": "Sales per hour", "kind": "combo", "unit": "M CLP",
  "datasets": { "orders": { "columns": [ { "name": "hour", "type": "number" }, { "name": "total", "type": "number" } ], "rows": [ [9, 58980], [10, 45990] ] } },
  "data": { "from": "orders", "by": "hour", "sum": "total", "sort": "name" }
}
```

## 10b. Sankey (`type: "sankey"`) — flow of quantities

```json
{
  "type": "sankey", "format": 3, "title": "Where the orders go", "unit": "$",
  "nodes": [ { "id": "web", "title": "Website" }, { "id": "paid", "title": "Paid", "color": "green" } ],
  "links": [ { "from": "web", "to": "paid", "value": 120 } ]
}
```

- `nodes`: `[{ id, title?, color? }]`; `links`: `[{ from, to, value }]` with `value` greater than 0. A cycle is an error.
- Or `data` (the same query as the chart): `steps` are the columns of each level, `color` groups the bands. They do not go together with `links`.
- `unit` (suffix), `direction` (`right` or `down`). Up to 60 nodes and 200 connections.

## 10c. Topic (`type: "topic"`) — partitions and groups

```json
{
  "type": "topic", "format": 3, "id": "orders", "title": "Orders", "partitions": 3, "keyName": "customer",
  "events": [ { "key": "Ana", "label": "created", "partition": 0, "offset": 0 }, { "key": "Beto", "label": "created", "partition": 1, "offset": 0 } ],
  "groups": [ { "id": "email", "title": "Email", "paceMs": 1500, "stopMs": 2300, "backMs": 7300, "committed": [1, 1, 0] } ]
}
```

- `events`: `[{ key?, label, partition?, offset? }]`; without `partition`, it is computed with `(murmur2(key) & 0x7fffffff) % partitions`; events without a key stay in one partition per batch.
- `groups`: `[{ id, title?, paceMs?, stopMs?, backMs?, committed? }]`; the committed offset is the next one to read; lag is the end minus the committed offset; reading does not delete and order holds only inside each partition.
- Up to 12 partitions, 200 events and 6 groups.

## 11. Wireframe (`type: "wireframe"`)

```json
{
  "type": "wireframe", "title": "Checkout", "device": "phone",
  "screens": [ { "title": "Payment", "elements": [
    { "kind": "navbar", "text": "Acme" },
    { "kind": "title", "text": "Pay order" },
    { "kind": "input", "text": "Card number" },
    { "kind": "row", "children": [ { "kind": "input", "text": "MM/YY" }, { "kind": "input", "text": "CVV" } ] },
    { "kind": "checkbox", "text": "Save card", "checked": true },
    { "kind": "button", "text": "Pay $12.990", "variant": "primary", "width": "fill", "note": "Disabled until validated" }
  ] } ]
}
```

- `device`: `phone`, `tablet`, `desktop` (also per screen). Several `screens` go side by side.
- Controls (`kind`): containers `row`, `column`, `card`, `section` (with `children`); navigation `navbar`, `sidebar`, `header`, `footer`, `tabs`, `breadcrumb`, `menu`, `pagination`, `stepper`; text `title`, `text`, `link`, `badge`, `alert`, `divider`, `spacer`; forms `button`, `input`, `textarea`, `select`, `search`, `checkbox`, `radio`, `toggle`, `slider`, `datepicker`; media `image`, `avatar`, `icon`, `video`, `map`, `chart`; data `list`, `table`, `progress`, `modal`.
- `items` = options, rows or tabs. Conventions:
  - `input`, `textarea`, `select`, `search`, `datepicker`: `items[0]` is the label above the field; `text` is the placeholder.
  - `list`: each item is `"title|subtitle|value"`.
  - `table`: cells separated by `|`; the first row is the header. A `[Paid]` cell is drawn as a badge.
  - `stepper`: `value` 0–100 marks the current step. `chart`: numeric `items` = height of the bars. `variant`: `default`, `primary`, `secondary`, `danger`, `ghost`. `value` 0–100 for `slider` / `progress`. `note` = sticky note beside it.

## Text, Mermaid, D2 and Structurizr

- **`.oak`**: the same diagram in short text. See `docs/DSL.md`. The live panel edits it the same as a `.json` (also on the canvas).
- **Canvas**: a diagram is edited on a free canvas with dots, without sheet, title or legend (charts do show the legend). «Page», next to the zoom, shows the sheet with its title and legend, as it is exported. A new diagram starts without a title; it is added in the properties. Dragging on empty space selects what is entirely inside the rectangle (with Alt, also what it touches; with Shift, it adds to the selection); the canvas moves by dragging with the right button, the middle button or with Space.
- **Import**: `.mmd` / `.mermaid` (flowchart, sequence, state, er, class, mindmap, gitGraph, gantt, pie, xychart, architecture-beta), `.d2` and `.dsl` (Structurizr) are drawn directly. What cannot be carried over is reported as "no se pudo llevar" (could not be carried over).
- **Convert**: `open-arch-kit convert file --to oak|json|mermaid|sql [--dialect postgres|mysql|mariadb|sqlite|sqlserver]`, the MCP tool `convert` or "Import…" / "Copy as Mermaid" / SQL in the panel. See also **Export ER to SQL and read a database**.

### Styles in Mermaid

They pass in both directions. What does not fit is reported.

| Oak | Mermaid | Where |
|---|---|---|
| `styles.node` | `classDef default` (in state, one more class: Mermaid does not allow `default` there) | flow, architecture, state, class, er |
| `styles[".name"]` | `classDef name` | same |
| `class` of a node | `class a,b name` (`cssClass` in class) | same |
| `fill`, `stroke`, `textColor`, `weight`, `line`, `dash`, `opacity`, `radius`, `font`, `fontSize` written on a node | `style a …` | same; in class there is no `radius`, and in er there is also no `line`, `dash` or `opacity` |
| `color`, `weight`, `line`, `dash`, `opacity` of a connection, its own or from its style | `linkStyle` for each connection; also `dashed`/`dotted` → `-.->` and `thick` → `==>` | flow, architecture |
| `start` and `end` of a connection: `arrow`, `circle-filled`, `cross` or `none`, at the end or equal at both ends | `-->`, `--o`, `--x`, `---`, `o--o`, `x--x` | flow, architecture |
| `motion: dashes` of a connection, with its `speed` | `a e@--> b` and `e@{ animate: true }` (or `animation: fast`) | flow, architecture |

- **To Mermaid**: these are lost: `align`, `valign`, `shadow` and its detail, `fillTo`, `fillAngle`, `rotate`, `route`, `headSize`, `travel`, `carry` and `every`, the other arrowheads and the other motions, animations, packets, own icons and actions, and also all the style of the connections of state, class and er. An er diagram allows only integer numbers: `weight` and `fontSize` are rounded. A name with `-` is written with `_`. A file without `format` passes only `fill`, `stroke`, `textColor`, `weight`, `line` and `opacity` of its nodes, and nothing in er.
- **Architecture**: `architecture-beta` does not allow styles. If a node has any of the fields in the table, or a connection in a file with `format`, it comes out as `flowchart`. In a file without `format` and without labels, the styles that are only on connections are lost.
- **From Mermaid**: `classDef`, `class` and `style` of flowchart, state, class, er and architecture pass to `styles`, `class` and own fields, with `"format": 2` if needed. Also `:::name` (flowchart, state, class, er), `cssClass` (class) and `linkStyle` (flowchart; `linkStyle default` passes to `styles.edge`). From a box, `fill`, `stroke`, `color`, `font-size`, `font-family`, `rx`, `ry`, `stroke-width`, `stroke-dasharray` and `opacity` are read; from a connection, `stroke`, `stroke-width`, `stroke-dasharray` and `opacity`, and also `==>` (`weight: thick`), `--o`, `--x` and `e@{ animate: true }`. A `stroke-dasharray` equal to that of `dashed` (`6 4`) or `dotted` (`2 4`) passes to `line`; another one, to `dash`. Names are adapted (`Mi_Clase` → `mi-clase`) and CSS colors pass to `#rrggbb` (`white` → `#ffffff`, `#f9f` → `#ff99ff`).

## Technologies (`tech`) and icons

An architecture node (or a flow action) can declare `"tech": "<key>"`. It inherits title, stereotype and
icon; any field that you write (`title`, `stereotype`, `icon`) wins.

```json
{ "id": "sql", "tech": "gcp.cloudsql", "title": "Cloud SQL · PostgreSQL 18", "lines": ["Private IP"] }
{ "id": "cache", "tech": "redis" }
{ "id": "q", "tech": "aws.sqs" }
```

Full catalog: tool `list_tech` (optional filter). Groups:

- **Google Cloud**: gcp.cloudrun, gcp.functions, gcp.gke, gcp.compute, gcp.cloudsql, gcp.alloydb, gcp.spanner, gcp.bigtable, gcp.firestore, gcp.memorystore, gcp.bigquery, gcp.gcs, gcp.pubsub, gcp.tasks, gcp.scheduler, gcp.workflows, gcp.dataflow, gcp.dataproc, gcp.composer, gcp.looker, gcp.vertexai, gcp.apigateway, gcp.apigee, gcp.lb, gcp.cdn, gcp.armor, gcp.dns, gcp.vpc, gcp.vpn, gcp.interconnect, gcp.secretmanager, gcp.kms, gcp.iam, gcp.logging, gcp.monitoring, gcp.artifactregistry, gcp.cloudbuild
- **AWS**: aws.ec2, aws.lambda, aws.ecs, aws.fargate, aws.eks, aws.rds, aws.aurora, aws.dynamodb, aws.elasticache, aws.s3, aws.sqs, aws.sns, aws.eventbridge, aws.kinesis, aws.msk, aws.stepfunctions, aws.redshift, aws.athena, aws.glue, aws.opensearch, aws.bedrock, aws.apigateway, aws.alb, aws.cloudfront, aws.route53, aws.waf, aws.vpc, aws.directconnect, aws.cognito, aws.iam, aws.secretsmanager, aws.kms, aws.cloudwatch, aws.ecr
- **Azure**: azure.appservice, azure.functions, azure.aks, azure.vm, azure.sql, azure.cosmosdb, azure.redis, azure.blob, azure.servicebus, azure.eventhubs, azure.apim, azure.frontdoor, azure.keyvault, azure.entra, azure.monitor
- **Databases**: postgres, mysql, mariadb, sqlserver, oracle, sqlite, mongodb, redis, memcached, cassandra, elasticsearch, clickhouse, neo4j, influxdb, timescale, cockroachdb, snowflake, databricks, supabase, minio
- **Messaging / data**: kafka, rabbitmq, pulsar, nats, mqtt, spark, flink, airflow
- **Application**: nestjs, nodejs, fastify, typescript, react, nextjs, vue, angular, spring, java, dotnet, python, fastapi, django, go, php, graphql
- **Infrastructure**: docker, kubernetes, helm, openshift, nginx, apache, tomcat, traefik, envoy, istio, kong, cloudflare, terraform, vault, keycloak, auth0, linux, ubuntu, redhat, windows, vmware, vpn, firewall, lb
- **Observability and CI/CD**: grafana, prometheus, datadog, newrelic, sentry, opentelemetry, jaeger, github, githubactions, gitlab, jenkins, argocd
- **Generic**: user, browser, mobile, api, service, server, vm, db, cache, queue, topic, storage, file, sftp, mail, cron, erp, pos, scale, device, store, datacenter, dashboard, ai

Icons (`icon`):

- **Local** (thin line, report style): db, server, cloud, pubsub, run, cache, scale, store, shield, lock, key, user, file, clock, alert, check, monitor, network, sync, api, history, analytics, layers, filter, trash, gear, queue, function, bucket, container, lb, cdn, gateway, firewall, browser, mobile, mail, search, ai, stream, registry, warehouse, vm, erp, chip, bell, dashboard, scheduler, cert, cluster, payment, git.
- **Brand logos**: `"si:<slug>"` from [simpleicons.org](https://simpleicons.org) (3.400+; the project is CC0, but some logos have their own license: see `notices/icons/si.md`). Search with `list_icons` + `query`. AWS and Azure have no per-product logos in Simple Icons: the catalog uses the local icon of the function and the provider goes in the stereotype.
- `"iconColor": "theme"` (default): everything in the blue of the report. `"iconColor": "brand"`: logos in their official color (note: some are red or yellow; the rule "red only for risks" no longer holds).

## Pages (`type: "pages"`)

Every document has one or more pages, on the web and locally. One with a single page is written as its diagram, with nothing else. With two or more, the file has the `pages` list. The editor shows at the bottom left which one you are on, with arrows to go to the previous or the next one.

- **See all**: the name of the page opens the list. There you go to one, change its name (`F2`), delete it (`Del`) and reorder by dragging (`Alt` + `↑` `↓`). From 8 pages on it has a search box by name, type or number.
- **Add a page**: the `+` button next to the name, or the command `page_add`. It works in any document: what it already had stays as the first page (`page-1`), and it is drawn the same.

```json
{
  "type": "pages",
  "title": "Pricing platform",
  "pages": [
    { "id": "architecture", "name": "Architecture", "diagram": { "file": "arch.json" } },
    { "id": "progress", "name": "Progress", "diagram": { "type": "chart", "...": "inline" } }
  ]
}
```

- `pages[].id`: unique; `name`: the name of the page.
- `diagram`: the spec inline, or `{ "file": "path" }` relative to the pages file (`.json`, `.oak`, `.mmd`, `.d2`, `.dsl`). The errors of a referenced file name that file and its line.
- `render pages.json` writes `pages-<id>.svg` / `.png` for each page, **one** `pages.html` with a tab for each page and **one** `pages.pdf` with one page per diagram (each of its own size).
- `format`, `colors`, `styles`, `motions`, `packets` and `icons` at the root apply to all inline pages (see **Named styles and colors**). With `"format": 3`, `datasets` and `bodies` too.
- In `.oak`: `pages "Title"` and each `page id "Name"` with its diagram indented below (see `docs/DSL.md`).
- Mermaid and SQL do not allow several pages: the editor converts the one in view.

## Code map and drift

- **Draw**: `open-arch-kit discover <folder> --out map.json` (or `.oak`), or the tool `discover_architecture`. It reads the manifests (package.json, go.mod, pyproject, requirements, pom, Dockerfile, docker-compose) and the imports of JS/TS, Python and Go. Each package is a node; with `--depth modules` (default) the folders of `src/` are too. Databases, queues and cache come from the real imports, not from the text.
- **Review**: the map is a draft. Change titles, add nodes by hand, move boxes in the panel: `drift` does not overwrite them.
- **Compare**: `open-arch-kit drift <folder> --diagram map.json` (or the tool `drift_report`) lists new parts, parts that no longer exist, changed technology and new or lost connections, with their evidence. It exits with 1 if there are differences: use it in CI.
- **Update**: `--write` (or `write: true`) adds what is new, removes what is no longer there and keeps positions, titles and manual nodes.

## Check the drawing (`lint`)

- **What it does**: `open-arch-kit lint <file.oak|.json|folder>...` looks at the finished drawing and writes one line for each problem (file, line, column, rule and severity) and a summary. `--profile draft|standard|presentation|strict`, `--themes light,dark`, `--widths 930,358`, `--rules R02,G04` or `--skip R02`, `--format json`, `--lang en`.
- **Exit**: 0 passes, 1 there are blocking problems, 2 the command or the configuration is wrong, 3 something could not be measured.
- **What was already there**: `--write-baseline base.json` saves what exists today; with `--baseline base.json` only what is new or gets worse blocks, and the rest is still shown. If the profile or the rules version changes, you must create it again.
- **Exceptions**: `oak-lint.json` next to the diagram or in the current folder: `profile`, `themes`, `widths`, `skip`, `limits` and `exceptions: [{ "rule", "subject", "reason", "until" }]`. The reason is mandatory.
- **Fix**: `--fix` writes the file only if it did not change in the meantime; `--fix --dry-run` shows the change and does not write. Lines placed by hand are not moved without `--manual-routes`.
- **Agents**: the tools `diagram_lint` (read only) and `diagram_autofix` (`mode: "preview"` and then `"apply"` with `expectedRevision` and `patchId`). They are available without an account or with `OAK_TOOLS=all`.

## Editing with MCP tools (editor commands)

The editor and the agent use the same code: each command is one of the editor's, so it does the same as the button or the shortcut (deleting hands over the content of a zone, moving respects what is locked, a single undoable step). They run as operations of `canvas_edit` (with `file`, a panel file, or `path`, a direct file) or of `cloud_edit_doc` (account document), and you request their arguments with `command_help`. Diagram commands also take `page` (page of a pages document; by default the one open in the panel). With `OAK_TOOLS=all` each command is also a tool of its own.

- Elements: `add_node`, `set_text` (visible text of an element; `followId` makes the id follow the text), `set_fields` (content fields of the inspector, validated by their type; `null` removes a field), `diagram_settings` (title, kicker, subtitle, direction, icon color and legend), `duplicate` (also copies the connections between the duplicates), `rename` (changes the id and updates connections, zones, comments and the steps and actions of `animate`), `delete`, `style` (appearance of elements, also their `class`; `null` removes a field), `table_edit` (rows, columns and cells of a `table` or `list` shape).
- Styles: `style_rule` works on the styles and colors of the file, with `action`: `set_style` (`name`: `node`, `edge`, `shape` or `.name`; `look`: the properties, `null` removes one), `set_color` (`name`, `value`), `rename_style` and `rename_color` (`name`, `to`; they also change the uses), `move_style` (`name`, `to`: position from 0), `remove_style` and `remove_color` (if it is in use it refuses and says where; with `force` it also removes the uses). `level` chooses `file` (shared by the pages) or `page`; without it, it uses the level where the name exists, and the page for a new one. When two or more elements have the same appearance, create the style with `style_rule` and give them the `class` with `style`, instead of repeating fields. `explain_element` says which class each value comes from. `look_apply` puts a complete appearance on the file or on a page (`look`: `signal`, `blueprint`, `terminal`, `paper`, `pastel`, `ink` or `none`; `level`: `file` or `page`).
- Layout: `move` (respects `locked`), `nudge` (shifts by `dx`, `dy`; a piece of the other diagrams goes anywhere, with its `shiftX` and `shiftY`), `resize` (changes the size of nodes and free shapes; a piece of the other diagrams grows as a whole, with its `scale`), `rotate` (rotates nodes, pieces and free shapes around their center: `angle` = final rotation, `by` = degrees to add), `lock` (locks or unlocks positions), `align` (`left|center|right|top|middle|bottom`), `distribute` (`h|v`, 3 nodes or more), `auto_arrange` (removes pinned positions; locked ones stay), `reparent` (moves nodes and zones to another lane, zone, namespace or composite state, or `root`), `group` (groups or ungroups free shapes; with boxes and zones, it encloses them in a new zone or removes it and keeps its content), `order` (layers: `front|back|forward|backward`).
- Connections: `connect` (adds a connection with type, label, preset, markers, line, multiplicities and roles; in ER it accepts `fromColumns` / `toColumns` and, without them, links the relation or adds the missing FK column; a second relation between the same tables needs a free `fk` column or explicit columns), `reverse_edge`, `reconnect_edge` (`end`: `from|to`, `node`, optional `side`), `edge_route` (`via`, `exit`, `enter`, `labelAt`, `reset` for the manual path), `relation_key` (key of an ER relation: `action` `auto` links or adds the missing FK column, `set` uses `fromColumns` / `toColumns`, `clear` removes the link). A connection is named `"source->target"` or by its path (`edges.2`).
- Parts: `part_add`, `part_delete`, `part_duplicate`, `part_rename`, `part_key` for sequence, mind map, gantt, gitgraph, chart and wireframe; `chart_edit` edits data, series, categories and type of a chart; `gantt_edit` edits links, tasks, progress, dates, collapsed sections, baseline, milestones and holidays of a Gantt chart.
- Animation: `animation_edit` edits the `animate` block of any diagram type, with steps counted from 0: `set` (`preset`, `durationMs`, `loop`; `null` removes the field), `auto` (writes the automatic order as steps), `add_step`, `update_step`, `move_step`, `remove_step` and `clear` (the steps, or everything with `scope: "all"`). `add_step` and `update_step` also take `actions`, the whole list of actions of the step. An action is named by its `step` and its position, a list of numbers from 0 (`[0, 1]` is the second action under the first): `actionPath` in the tool, where `path` is the file, and `path` in the `args` of a `command` op. `add_action` (`do`: the action; without a position, at the end of the step), `update_action` (`changes`; `null` removes an option), `move_action` (`to`, `toStep`), `indent_action` (`by`: 1 puts it under the previous one, -1 takes it out) and `remove_action` (with `lift`, what is under it moves up one level). Deleting an element also removes its steps and actions, and renaming it makes them follow.
- Own animations, packets and icons: `motion_define` (`action`: `set` with `name`, `durationMs` and `frames`; `rename`; `remove`) and `packet_define` (`set_packet` with `name` and `packet`, where `null` removes a field; `rename_packet`, `remove_packet`; `set_icon` with `name` and `svg`; `rename_icon`, `remove_icon`). `level` and `force` work as in `style_rule`: deleting something in use refuses and says where, and renaming changes its uses.
- Clipboard: `paste` pastes nodes copied in the editor at `x`, `y`.
- Comments: `start_thread`, `reply_comment`, `resolve_thread`.
- Pages, in any document: `page_add`, `page_rename`, `page_move`, `page_delete`.
- Document: `replace` replaces the complete document in file mode.
- Besides commands, `canvas_edit` has low-level operations (`set`, `add`, `delete`, `move`, `replace`). A command goes like this: `{ "op": "command", "name": "align", "args": { ... }, "page": "p1" }` to run any command inside the same list of operations.

## Recommended workflow (agents)

0. If you have `cloud_create_doc`, the diagrams live in the person's editor: create them with it, change them with `cloud_edit_doc` and give them the link; do not open a panel or leave files. If you do not have it and the person wants to watch while you work: `live_preview` with the folder of the specs. Then only write/edit the `.json` or `.oak` files in that folder; the panel updates by itself.
1. Write the spec. Use `validate` if in doubt. If two or more elements have the same appearance, define it once as a style.
2. `render_diagram` with `preview: true` → look at the PNG. Fix: long texts → shorten them; diagram too wide → add `aspect` or use `direction: "down"`; too many crossings → reorder nodes/edges (the order of the JSON matters).
3. Repeat until it looks professional (at least 2 reviews).
4. If they ask for motion: define the animations and packets first, and tell one idea per step, three to six steps with a short text. A packet is data that travels, a pulse is something that received, a color change is something that ended up different. What tells nothing stays still. Leave 2 to 4 seconds on the last step.
