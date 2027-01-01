# The `.oak` language — reference

`.oak` is a short, plain-text, line-based way to write **any diagram** of the kit. An `.oak` file translates to the same JSON object that the equivalent `.json` would have (see `docs/GUIDE.md` for the meaning of each field) and is validated with the same schema.

```
flow right
title "Order ingestion"
lane ingest "Core ingest"
  start
  recv "Receive message" [sub: "JSON payload"]
  valid? "Valid?"
  batch "Save the batch"
recv -> valid
valid -> batch : valid
```

API (`oak-format/engine/dsl/index.js`, no Node dependencies, runs in the browser):

- `parseOak(text)` → `{ data, errors, locate }`. It never throws: each problem is a `Diagnostic` with the exact line and column and a message that says how to fix it. `locate(['nodes', 3, 'tech'])` returns the span of text that produced that value, to show schema (zod) errors on the right line.
- `toOak(data)` → **canonical** text. Throws if `data` is not a diagram or a pages document.

## 1. Lexical rules

- **One statement per line.** Empty lines do not count.
- **Comments:** `#` to the end of the line, when the `#` starts a word (`C#` is not a comment). Inside quotes it is never a comment.
- **Indentation = nesting.** A line indented more than the previous one goes *inside* it (lanes, zones, columns, members, mind map branches, controls…). 2 or 4 spaces both work (tab = 4), but be consistent.
- **Quotes:** `"…"` with JSON escapes (`\"`, `\\`, `\n`, `é`). They are needed when the text has `" [ ] { } # @`, has spaces at the edges, or starts with an arrow, `-`, `*` or `:`. In attributes, also when the value has spaces or commas.
- **Ids:** letters, numbers, `_ . -` (as in JSON). An id that does not follow this goes in quotes.
- **Keywords** only count at the start of the statement. A node whose id is a keyword (`title`, `lane`, `zone`, `shape`, `comment`…) is written with a prefix: `node title "Title"`.
- **Arrows** separated by spaces: `a -> b`, not `a->b`.

## 2. Header and directives

The **first line** is the type, with an optional direction: `flow`, `architecture`, `gantt`, `sequence`, `er`, `class`, `state`, `mindmap`, `gitgraph`, `chart`, `sankey`, `topic`, `wireframe`; direction `right` or `down`. In `chart` the chart type goes there too (`chart donut`). A file with styles, its own animations, packets, its own icons or actions also has `format 2` (`architecture right format 2`, see **Styles and colors**). A file with data, bodies, scenarios, traces, live tables, gauges, heat maps, `on tap`, the new charts or the new actions has `format 3` (`architecture right format 3`, see **Data, bodies and views (format 3)**), which includes everything in `format 2`. A file with constants, templates, transitions, effects or style packages has `format 4` (see **Reuse and share (format 4)**), which includes all of the above. `format 5` dresses every piece of every type, the zones and the page (see **Everything can be changed (`format 5`)**), and `format 6` brings boxes with parts and ports (see **Elements: boxes with parts and ports (`format 6`)**).

**In a new diagram write `format 6`**: it includes all the others, so nothing that you add later asks for another number. In the examples of this guide the number is the lowest one that they need. Keep the number of a file that already exists, and raise it only when something asks for it: from `format 5` some lines are drawn in another way.

Directives (at the start of a line, not indented; the `:` after the word is optional):

| Directive | Field | Example |
|---|---|---|
| `title`, `kicker`, `lead` | text | `title "Where each piece lives"` |
| `aspect` | number | `aspect 2.4` |
| `iconColor` | `theme` \| `brand` | `iconColor brand` |
| `lang` | `es` \| `en` | `lang en`: the language of the words that the drawing itself writes (`es` if not written) |
| `legend` | boolean | `legend off` (alone = `true`) |
| `direction` | `right` \| `down` | normally goes on the first line |
| `set key: value` | any field | `set $schema: "…"` — fields with no syntax of their own |

In `architecture` with `lang en`, a title equal to the Spanish name of a generic technology is drawn in English: `Tienda` comes out as `Store` and `Usuario` comes out as `User`. This also happens if you wrote it yourself and the box has no `tech`, and it happens the same way with `stereotype` (`servicio` comes out as `service`). A title with more words (`Tienda central`) stays as it is.

Booleans: the word alone is `true`; `off`, `false` or `no` is `false` (`workdays`, `workdays off`).

Directives of each type: `today`, `scale`, `workdays`, `holidays`, `summaries`, `critical`, `barText` (gantt); `autonumber` (sequence); `layout` (mindmap); `mainBranch` (gitgraph); `kind`, `unit`, `yMin`, `yMax`, `showValues`, `categories` (chart); `unit` (sankey); `device` (wireframe).

## 3. Attributes `[…]`

At the end of a statement: `[key: value, flag, …]`.

- `key: value` — any field of the object (`tech: gcp.cloudrun`, `status: prop`, `width: 200`).
- **Flag** (a word alone): a boolean set to `true` (`box3d`, `milestone`, `activate`) or an enum value that only one key accepts (`[actor]` → `kind: actor`, `[pk]` → `key: pk`, `[decision]` → `kind: decision`). If the value is ambiguous (`prop` is `status` and `variant` in architecture), the `key: value` form is required. `shadow`, `motion` and `speed` give up the word: `[soft]` in architecture is still `variant: soft` and `[normal]` on a connection is `weight: normal`; in those cases write `shadow: soft` or `speed: normal`.
- **Values:** word (`gcp.pubsub`, `2w`, `2026-11-02`), number (`-12.5`), boolean, quoted text, list `[a, "b c"]` or object `{x: 1, y: 2}`.
- A field that the schema does not know is **not lost**: it is saved in `data` and is also reported as a diagnostic (with a suggestion if it looks like a typo).
- An explicit empty list is written `[children: []]` (to tell it apart from "no list").
- `icon` takes an Oak icon (`db`), a brand logo (`si:react`), a cloud product (`cloud:aws-lambda`), one from a library (`aws4:lambda`) or, with `format 2`, one from the file (`own:box`). `tech` takes a catalog key (`postgres`, `aws.lambda`). The catalog and the Oak icons are in `docs/GUIDE.md`, under **Technologies (`tech`) and icons**.

## 4. Positions

The positions that the visual editor saves (`positions` in flow, architecture, er, class and state) go at the end of the line that declares the id: `api "Core API" @ 120,40`. A locked position (`"locked": true`) has the word `locked` at the end: `api "Core API" @ 120,40 locked`. The positions of ids that no line declares go in a block:

```
positions
  ghost 10, 20
  fixed 30, 40 locked
```

`locked` is only valid for node positions; on a shape or a comment it is an error.

## 5. Connections

`source -> target : label [attributes]`. The label goes after `:` to the end (or to the attributes); it needs no quotes except in the cases of section 1. One connection per line.

| Arrow | Meaning |
|---|---|
| `->` | connection (no `kind`) |
| `-->` | same as `->` (Mermaid alias) |
| `<->` | `kind: both` |
| `[kind: …]` | `flow`, `ret`, `prop`, `risk`, `sync`, `async`, `plain`; flag: `[ret]` |

Connection style, each one optional and on top of the look of the `kind`. All apply in flow, architecture and state transitions; in er and class relations, all except `line` and `dash`, which are part of the notation there:

| Attribute | Values | Flag |
|---|---|---|
| `route` | `ortho` (default), `curved`, `straight` | `[curved]` |
| `line` | `solid`, `dashed`, `dotted` | `[dashed]` |
| `dash` | custom dashes, `[dash, gap, …]`: 2 to 6 numbers from `0.5` to `64` pixels; wins over `line` when both are present | no |
| `weight` | `thin`, `normal`, `thick` or a number from `0.5` to `24` (pixels); the arrowhead grows with the number | `[thick]` |
| `headSize` | from `0.5` to `4`: multiplies the arrowhead size | no |
| `color` | `teal`, `green`, `amber`, `red`, `gray`, `blue`, `"#rrggbb"` or a color of the file | `[red]` |
| `opacity` | from `0` to `1` | no |
| `motion` | `none` (always still), `dashes`, `dot`, `glow` or an animation of the file | `[dot]` |
| `speed` | `slow`, `normal`, `fast` | `[fast]` |
| `travel` | `forward` (normal), `back` (reversed), `both` (goes and returns); only with `motion: dashes`, `motion: dot` or `carry` | no |
| `carry` | a packet of the file that always moves along the connection, at the speed of `speed` and in the direction of `travel` | no |
| `every` | how often a `carry` packet leaves: from `200ms` to `60s`; `1200ms` if not written | no |
| `class` | one or more styles of the file (see **Styles and colors**) | no |

```
a -> b : yes [route: curved, line: dashed, weight: thick, color: red]
b -> c [straight, dotted, blue]
c -> d [color: "#7c3aed"]
d -> e [motion: dot, speed: fast]
```

Two pairs cannot go together on the same connection and give an error: `carry` with `motion: dot`, and `speed` with a custom animation if there is no `carry`. With `carry`, `speed` changes the speed of the packet, and the custom animation keeps its own timing. If one of the two comes from a style, what is written on the connection wins.

`motion`, `speed`, `travel`, `dash` and `headSize` also apply to free arrows. `class`, `opacity`, `travel`, `dash`, `headSize`, `carry`, `every`, a custom animation, a numeric `weight`, a color with a custom name and, in er and class, `color` and `weight` need `format 2`:

```
architecture right format 2
app "App"
api "API"
app -> api : goes and returns [weight: 4, opacity: 0.8, motion: dot, travel: both]
```

Manual path (the visual editor writes it; without it the connection routes itself). Applies in flow, architecture, state and in er and class relations:

| Attribute | Values | Flag |
|---|---|---|
| `via` | waypoints `[x y, x y]` (up to 64; negatives allowed) | no |
| `exit` | side where it leaves the source: `top`, `right`, `bottom`, `left` | no (write `exit: right`) |
| `enter` | side where it reaches the target: `top`, `right`, `bottom`, `left` | no (write `enter: top`) |
| `labelAt` | position of the label along the path, from `0` to `1` | no |

```
a -> b : yes [via: [120 40, -20 300], exit: right, enter: top, labelAt: 0.3]
```

A free color goes **in quotes**: a bare `#` starts a comment. The canonical form writes `key: value`.

## 6. Types

The color of a box of flow, architecture, er, class or state is `fill` (background) and `stroke` (border), and it needs a format on the first line (`format 2` or higher; `format 6` in a new diagram). It has no `color`: that is for connections. Use a soft `fill`, so the text reads well on it.

```
flow right format 6
ok "Approved" [fill: "#e6f4ea", stroke: green]
no "Rejected" [fill: "#fdecea", stroke: red]
```

The nodes of flow, architecture, er, class and state also accept `shadow` (`none`, `soft`, `deep`, `hard`) and `rotate` (degrees clockwise, from -360 to 360): `api "Core API" [shadow: deep, rotate: 30]`. With `format 2` they also accept, even though the lists below do not repeat them: `class`, `opacity`, the border (`line`, `dash`, `weight`), the corners (`radius`), a gradient (`fillTo`, `fillAngle`), the shadow detail (`shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`) and a custom animation (`motion`). Their values are in **Styles and colors**.

### Other figures and arrowheads

**Other `kind`s.** `[kind: …]` changes the figure of a box. The ones that the examples below do not write:

| Type | `kind` |
|---|---|
| flow | `terminator`, `data`, `document`, `multi-document`, `predefined`, `database`, `manual-input`, `manual-operation`, `preparation`, `connector`, `off-page`, `delay`, `display`, `annotation`, `loop-limit`, `internal-storage`, `stored-data`, `direct-data`, `sequential-data`, `sort`, `collate`, `merge`, `extract`, `or`, `summing-junction`, `punched-card`, `paper-tape`, `parallel-mode`; DFD: `dfd-process`, `dfd-external`, `dfd-store`; UML: `call-behavior`, `object-node`, `pin`, `send-signal`, `accept-event`, `accept-time`, `flow-final`; BPMN: `bpmn-task`, `bpmn-subprocess`, `bpmn-call`, `bpmn-event`, `bpmn-gateway`, `bpmn-data-object`, `bpmn-data-store` |
| architecture (C4) | `person`, `external-person`, `system`, `external-system`, `container`, `component`, `database`, `queue`, `webapp`, `mobile`; zones: `boundary`, `enterprise-boundary`, `system-boundary`, `container-boundary`, `deployment-node` |
| class | `object`, `package`, `component`, `node`, `actor`, `usecase`, `note`, `artifact`, `device`, `execution-environment`, `provided-interface`, `required-interface`; a `component` takes `ports: provided\|required\|both` |
| state | `junction`, `deep-history`, `entry-point`, `exit-point`, `terminate` |
| er | `weak-entity`, `associative`, `attribute`, `key-attribute`, `multivalued`, `derived`, `relationship`, `identifying-relationship`, `view`, `routine` |

In a BPMN box, `marker` sets its marker: in tasks `user`, `service`, `script`, `manual`, `send`, `receive`, `rule`; in events `start`, `intermediate`, `end` and their variants (`start-message`, `start-timer`, `catch-message`, `throw-message`, `catch-timer`, `catch-error`, `end-error`, `end-terminate`…); in gateways `exclusive`, `parallel`, `inclusive`, `event-based`, `complex`. `w` and `h` set the size of a box.

The arrowheads of a flow, architecture or state connection are `start` and `end`: `none`, `arrow`, `open`, `triangle`, `triangle-filled`, `diamond`, `diamond-filled`, `circle`, `circle-filled`, `cross`, `slash`, `cf-one`, `cf-zero-one`, `cf-many`, `cf-zero-many`. Their ends take text with `fromCard`, `toCard`, `fromRole` and `toRole` (also in class).

### flow — UML activity

- Node: `id "Label" [attributes] @ x,y`. No `kind` = action.
- Node type as a prefix: `start [id]`, `end [id]`, `decision id`, `fork id`, `note id`, `action id` (explicit `kind`). Without an id, the id is the word (`start` → id `start`). Shortcut: `valid? "Valid?"` = decision.
- Attributes: `sub`, `tech`, `icon`, `status`, `class`, `fill`, `stroke`, `line`, `weight`, `opacity`, `z`, `textColor`, `font`, `fontSize`, `align`, `valign`, `shadow`, `rotate` (free colors `"#rrggbb"`, in quotes).
- Lane: `lane id "Title"` with its nodes indented below. If the nodes cannot go inside (different order, repeated), the canonical form uses `lane id "Title" [nodes: [a, b]]`.

```
flow right
title "Ingestion: from payload to consolidated table"
aspect 2.4

lane ingest "Core ingest · NestJS"
  start
  recv "Receive message" [sub: "pull · ≤ 5,000 in flight"]
  decision valid "Valid?"
  end end1
lane pg "PostgreSQL"
  history "INSERT price_history" [status: prop] @ 300,120

start -> recv
recv -> valid
valid -> history : valid [kind: prop]
valid -> end1 : invalid
```

### architecture — context, deployment, C4

- Node: `id "Title" [tech, stereotype, lines, icon, variant, box3d, status, width, source, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y`. The title is optional if there is a `tech`. `source` = where it comes from in the code (`"src/render"`, `"dep:postgres"`); `discover` writes it.
- Zone: `zone id "Title" [kind: gcp|country|store|plain, note: "…"]`; its nodes and subzones are indented (recursive).
- Connection: besides `kind` and `label`, `evidence: ["src/cli.ts:12", …]` = lines of code that prove it (`discover` writes it).

```
architecture right
iconColor brand

user "Customer app" [tech: mobile]
zone gcp "GCP · VPC" [kind: gcp]
  api "Core API" [tech: gcp.cloudrun, lines: ["NestJS", "min ≥ 1"], status: exist]
  db [tech: gcp.cloudsql, box3d]
  zone run "Cloud Run" [note: "«execution environment»"]
    job "Nightly job" [variant: prop, status: prop]

user -> api : HTTPS 443
api -> db : SQL [kind: sync]
api <-> job
```

### gantt

- `section "Title" [color, collapsed]` and its tasks indented: `id "Name" [start, after, lag, duration, end, milestone, status, progress, owner, color, label]`.
- `after: a` or `after: [a, b]`; `lag: 2d` waits after the last predecessor. Dates `YYYY-MM-DD`, duration `5d` / `2w`.
- `color`: `teal` | `green` | `amber` | `red` | `gray` | `blue` (works as a flag: `[blue]`). `collapsed` folds the section: only its summary bar shows.
- `marker "Label" [date: 2027-02-26, color: amber]`: vertical line with a label, not indented.
- `baseline id [start: 2026-12-07, end: 2026-12-18]`: agreed dates of a task (baseline), not indented; one per task.
- Directives: `holidays 2026-12-25, 2027-01-01` (holidays), `summaries` (summary bar per section), `critical` (critical path), `barText label|owner|name|none` (text on the bars), `workload` (load per person).

```
gantt
today "2026-12-14"
workdays
holidays 2026-12-25
critical
workload

marker "Year-end close" [date: 2026-12-31, color: amber]
section "Analysis and design" [blue, collapsed]
  survey "Requirements survey" [start: 2026-11-02, duration: 2w, status: done, owner: Architecture]
  design "Design approved" [after: [survey], milestone]
section "Construction"
  ingest "Batch ingestion" [after: design, lag: 2d, duration: 3w, status: active, progress: 70, owner: Data, label: "Batch 1"]
baseline ingest [start: 2026-11-16, end: 2026-12-04]
```

### sequence

- Participants: `participant id "Name"` (no `kind`), or with the type as a word: `actor`, `service`, `database`, `queue`, `external`. Attributes: `tech`, `icon`, `status`.
- Message: `a -> b : text` (no `kind`), `a ->> b` (`async`), `a --> b` (`reply`); `create`, `destroy` and an explicit `sync` with `[kind: …]`. Attributes: `activate`, `deactivate`, `status` and `labelAt`, the place of the text on the line, from `0` to `1`.
- Note: `note over a, b : text`, `note left of a : text`, `note right of a : text`, `note a : text` (no `side`).
- Divider: `divider Text`.
- Blocks: `loop|alt|opt|par|critical|break "label"`, indented steps, `else "label"` branches and an `end` to close. It is also accepted without indentation (Mermaid style); there `end` is required.

```
sequence
autonumber

actor cli "Customer"
service api "Core API" [tech: nestjs]
database db

cli -> api : POST /login [activate]
api -> db : SELECT user
db --> api : row
note over api, db : bcrypt hash
alt "credentials ok"
  api --> cli : 200 [deactivate]
else "error"
  api --> cli : 401
end
```

### er — entity–relationship

- `entity id "Label" [status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y` and its columns indented: `name type [pk|fk|uk, nullable, note: "…"]`. The `id` is the table name in SQL; the label (optional) is the visible name.
- Crow's foot relation: left `||` one, `|o` zero or one, `}|` many, `}o` zero or many; right `||`, `o|`, `|{`, `o{`. Middle `--` identifying, `..` non-identifying. `a -> b` = relation without cardinalities (they can be given with `[fromCard: …, toCard: …]`). Accepts `fromColumns` and `toColumns`: `fromColumns[i]` of `from` pairs with `toColumns[i]` of `to`, with the same number of columns; the many side holds the key. In N:N they take no columns and the SQL creates a junction table. Several relations between the same two entities are allowed.

```
er right
entity users "Users"
  id uuid [pk]
  email "varchar(255)" [uk, nullable: false]
entity orders
  id uuid [pk]
  user_id uuid [fk]

users ||..o{ orders [fromColumns: [id], toColumns: [user_id]]
```

### class — UML classes

- `class Id "Label" [stereotype, status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y` and its members indented, as they are: a member with `(` is a method, otherwise an attribute. To force it (or if it starts with `#`, which would be a comment): `attr "#id: int"`, `method "run"`.
- `namespace id "Title"` with its classes indented.
- Relations: `--|>` inheritance, `..|>` implementation, `*--` composition, `o--` aggregation, `-->` association, `..>` dependency, `--` no `kind`. Other `kind`s: `directed-association`, `usage`, `include`, `extend`, `anchor`. Reversed forms are accepted (`<|--`). Cardinality in quotes next to the arrow: `A "1" --> "*" B : label`.

```
class down
namespace sales "Sales"
  class Order "Order" [stereotype: «entity»]
    +id: UUID
    +total(): Money
  class Item
class Base [stereotype: «abstract»]

Order --|> Base
Order "1" *-- "1..*" Item : contains
```

### state — state machine

- `state id "Label" [entry, exit, do, note, status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y`; substates are indented (composite state).
- Pseudostates as a prefix: `start [id]`, `end [id]`, `choice id`, `fork id`, `join id`, `history id`.
- Transitions: `a -> b : event [kind: …, class, route, line, weight, color, opacity, motion, speed, travel]` (at any level).

```
state down
start
state idle "Idle" [entry: "clear cache"]
state running "Processing"
  start s0
  state fetch "Read"
choice ok "Ok?"
end done

start -> idle
idle -> running : start()
running -> ok
ok -> done : yes
```

### mindmap — mind map

- `root Label [tech, icon, note, status]` and the branches indented: `Label [attributes]`. Bullets `- ` and `* ` are accepted. A node without a label: `[tech: gcp.bigquery]`.

```
mindmap
layout right
root Product [icon: layers]
  Growth [status: prop]
    SEO
    Referrals
  Retention [note: "monthly churn"]
```

### gitgraph

- `commit [message] [id, tag, kind: normal|highlight|reverse]`, `branch name`, `checkout name` (alias `switch`), `merge name [id, tag]`, `cherry-pick id [tag]`.

```
gitgraph
mainBranch "main"
commit Initial [id: c1, tag: v1.0]
branch feature/login
commit "Login screen" [highlight]
branch bugfix
commit "Fix startup" [id: c2]
checkout main
merge feature/login [tag: v1.1]
cherry-pick c2
```

### chart

- First line `chart bar|hbar|stacked|line|area|pie|donut`; with `format 3`, also `combo|scatter|radar|funnel|heatmap` (see **Data, bodies and views (format 3)**).
- `categories Jan, Feb, "Mar 2027"`; one series per line: `series Name 12, 19, 9 [status]` (a name with spaces in quotes).
- With `format 3`, a chart can read a `dataset` with a `data` line (see **Data, bodies and views (format 3)**), and a `scatter` takes its points with `points 9, 45990, paid [size: 3, label: L]`.

```
chart bar
unit "M CLP"
yMin 0
categories Jan, Feb, Mar
series Sales 12, 19, 9
series "Fixed costs" 8, 9, 7 [status: prop]
```

### sankey — flow of quantities (format 3)

- Header `sankey right|down format 3`. The width of each band is the quantity.
- Directive `unit "$"`. Nodes: `id "Title" [color]` (with the `node` prefix if the id is a reserved word). Connections: `source -> target : value`, a number greater than 0.
- Or `data dataset [steps: [col1, col2, …], sum: total, color: status]` to read a `dataset` instead of writing the connections. They cannot go together.
- A cycle is an error. It is explained in **Data, bodies and views (format 3)**.

### topic — topics, partitions and groups (format 3)

- Header `topic id "Title" format 3`. Line `partitions N [key: column]`; events `event key "label" [partition: 0, offset: 0]`; groups `group id "Title" [pace: 1500ms, stop: 2300ms, back: 7300ms, committed: [3, 2, 3]]`.
- It is explained in **Data, bodies and views (format 3)**.

### wireframe

- `screen "Title" [device: phone|tablet|desktop]` and its controls indented: `control Text [items, icon, variant, width, height, checked, value, note]`; the container controls (`row`, `column`, `card`, `section`…) have indented children.
- `width: 240` or `width: fill`; `items: [Home, Profile]`.

```
wireframe
device phone
screen "Login"
  navbar My App [items: [Home, Profile]]
  column [width: fill]
    title Welcome
    input Email
    checkbox Remember me [checked]
    button Sign in [variant: primary]
```

## 6b. Styles and colors (`format`, `color`, `style`, `class`)

A file can give names to its colors and to its styles, and use them on many elements. Change the style once and all of them change.

**When to use it:** when two or more elements have the same look. A look that is used only once is written on the element itself.

```
architecture right format 2
title "Checkout"

color brand "#c33c00"

style node [shadow: soft]
style .critical [fill: "#fde8e8", stroke: brand, weight: 2.5]
style .payment [color: brand, weight: 3.5, line: dashed]
style .retired [opacity: 0.5]

app "App" [tech: react]
api "API" [tech: nestjs, class: critical]
db "Orders" [tech: postgres, class: critical, fill: "#ffffff"]
legacy "Reports" [tech: java, class: [critical, retired]]

app -> api : Pays [class: payment]
api -> db : Saves
db -> legacy [class: retired]
```

### The key: `format 2` and `format 3`

- It goes on the **first line**, in any type of diagram. Without it, `color` and `style` are box names, as always, and no old file changes.
- There are five formats: `2` brings this section and **Animations, packets and actions**; `3` brings everything in `2` and also **Data, bodies and views (format 3)**; `4` adds **Reuse and share (format 4)**, `5`, **Everything can be changed**, and `6`, **Elements: boxes with parts and ports**. Using something from these sections without the format it needs is an error that says what to write. The editor and agent commands add it on their own.
- With `format 2` or `3`, a non-indented line that starts with `color`, `style`, `motion`, `packet` or `icon` and does not continue with an arrow is always a definition: if it is badly written it is an error on its line, never a box. With `format 3` the same happens with `dataset`, `body`, `scenario`, `on tap`, `trace` and `heat`. In flow and architecture, a box with one of those names is written with a prefix: `node packet "Packet"`, `node dataset "Table"`.
- A number higher than the program understands is rejected: "This file uses format 7 and this program understands up to 6."

### Define

| Line | What it does |
|---|---|
| `color brand "#c33c00"` | gives a name to a free color, in quotes: `"#rrggbb"`, with or without transparency |
| `style node [properties]` | the look of all boxes (in er and class, entities and classes) |
| `style edge [properties]` | that of all connections |
| `style shape [properties]` | that of all free shapes |
| `style zone [properties]`, `style page [properties]` | that of all zones and that of the page, with `format 5` |
| `style .critical [properties]` | a named style, to use it with `class` |
| `motion heartbeat 600ms`, with its `at` lines below | an animation (see **Animations, packets and actions**) |
| `packet order "Order" [attributes]` | a packet that travels along connections (same) |
| `icon box "<svg …>"` | a custom icon (same) |

- Names start with a lowercase letter and have only unaccented lowercase letters, numbers and `-`, up to 40 characters. Each kind of definition has its own names: a color, a packet and a box can have the same name. Defining the same one twice is an error.
- A named color is valid in `fill`, `fillTo`, `stroke`, `color`, `textColor` and `shadowColor`: in a style, in an element, in an animation, in a packet and in `set`. The palette (`teal`, `green`, `amber`, `red`, `gray`, `blue`) is valid in the same fields and cannot be redefined.
- Up to 100 colors and 100 styles per file, counting those of all its pages. The other limits are in **Animations, packets and actions**.

### Use: `class`

`[class: critical]`, or several: `[class: [critical, urgent]]`. Valid on nodes, connections and free shapes. The name goes without the dot.

### Which one wins

From weakest to strongest:

1. The look of the theme, of the `kind`, of the variant and of the `status`.
2. `style node`, `style edge`, `style zone` or `style shape`.
3. The classes, **in the order in which they are defined in the file**, not in the order of `class`.
4. What is written on the element itself.

In the example, `db` is white even though its class paints it pink.

### What each element takes

| Property | Box | Connection | er and class relation | Free shape | Free arrow | Zone | Piece | Message or flow |
|---|---|---|---|---|---|---|---|---|
| `fill` | yes | — | — | yes, `true` or `false` | — | yes | yes | — |
| `fillTo`, `fillAngle`, `stroke` | yes | — | — | — | — | yes | yes | — |
| `radius` | yes | — | — | yes | — | yes | yes | — |
| `color` | — | yes | yes | yes | yes | — | — | yes |
| `textColor`, `font`, `fontSize` | yes | — | — | yes | yes | yes | yes | — |
| `align`, `valign` | yes | — | — | yes | yes | — | yes | — |
| `shadow`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity` | yes | — | — | yes | — | yes | yes | — |
| `line`, `dash` | yes | yes | — | yes | yes | yes | yes | yes |
| `weight`, `opacity` | yes | yes | yes | yes | yes | yes | yes | yes |
| `motion` | yes, `none` or an animation of the file | yes | yes | yes, like a box | yes | yes, like a box, since `format 5` | yes, like a box | — |
| `route`, `speed`, `travel` | — | yes | yes | — | yes | — | — | — |
| `start`, `end` | — | yes | — | — | yes | — | — | — |
| `headSize` | — | yes | yes | — | yes | — | — | — |
| `carry`, `every` | — | yes | yes | — | — | — | — | — |
| `glow`, `glowColor` | yes | yes | yes | yes | yes | yes | yes | yes |
| `figure`, `subColor` | yes | — | — | — | — | yes | yes | — |
| `iconColor`, `iconFill`, `rotate`, `scale`, `shiftX`, `shiftY` | yes | — | — | — | — | — | yes | — |
| `titleFill`, `titleCase`, `titlePlace` | — | — | — | — | — | yes | — | — |
| `corner`, `labelFill`, `labelStroke`, `labelColor`, `labelFont`, `labelSize` | — | yes | yes | — | — | — | — | yes |

- A named style can mix: each element takes only what belongs to it. `style .critical [fill: "#fde8e8", stroke: red, color: red]` paints the background and border of a box, and the line of a connection.
- `align` and `valign` do not change the text of a free arrow.
- In er and class the line and the arrowheads state the type of relation: `line`, `dash`, `start` and `end` are an error in `style edge`, and if they come from a class they are ignored.
- A **zone** is what surrounds others: zone, lane, namespace, composite state, sequence block, gantt section or wireframe screen. A **piece** is any part of sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey or topic, and a **message or flow**, its lines. The three columns and the rows from `glow` on require `format 5`.
- In `style node`, `style edge`, `style zone` and `style shape`, a property that the element does not take is an error.
- These do not go in a style: position, size, `z`, `icon`, `tech`, `kind`, `status` or texts. They belong to each element.
- In gantt, sequence, mindmap, gitgraph, chart, wireframe, sankey and topic, `style node` and `style edge` dress the pieces and the lines since `format 5`; before that, styles were only useful for free shapes.

### Which value each property takes

| Property | Values |
|---|---|
| `fill`, `stroke`, `color`, `textColor` | the palette, `"#rrggbb"` or a color of the file; in a free shape, `fill` is `true` or `false`. On the shape itself and in `style shape`, `on` and `off` are also valid, or `fill` alone; in a named style, `on` is the name of a color |
| `fillTo` | the second color of a gradient that starts at `fill` or, without `fill`, at the normal color of the box |
| `fillAngle` | the direction of the gradient, from `0` to `360` degrees; `90`, top to bottom, if not written |
| `line` | `solid`, `dashed`, `dotted` |
| `dash` | `[dash, gap, …]`: 2 to 6 numbers from `0.5` to `64` pixels; wins over `line` when both are present |
| `weight` | `thin`, `normal`, `thick` or a number from `0.5` to `24` pixels. On a box border the names measure 1, 1.25 and 2.4; on a free shape, 1, 1.5 and 2.5 |
| `opacity` | from `0` to `1` |
| `radius` | from `0` to `64` pixels; it only rounds rectangular outlines, the others ignore it. On its own line, a free shape accepts up to `999` |
| `shadow` | `none`, `soft`, `deep`, `hard` |
| `shadowColor` | a color |
| `shadowX`, `shadowY` | how far the shadow moves, from `-64` to `64` pixels |
| `shadowBlur` | how much it blurs, from `0` to `64` pixels |
| `shadowOpacity` | from `0` to `1` |
| `headSize` | from `0.5` to `4`: multiplies the arrowhead |
| `motion` | `none` or an animation of the file; on a line, also `dashes`, `dot` and `glow` |
| `carry`, `every` | a packet of the file and how often it leaves, from `200ms` to `60s` |

- A shadow detail without `shadow` starts from `soft`. `shadow: none` removes it even if there is a color.
- `shadowX: 0, shadowY: 0` with a color gives a halo around the box.
- On a gradient, the text chooses light or dark from the average of the two colors. `textColor` sets it.
- `font`, `fontSize`, `align` and `valign` are in `docs/GUIDE.md`; `route`, `start`, `end`, `speed` and `travel`, in **Connections**.

```
architecture right format 2
title "The whole look"

color brand "#c33c00"

style .card [fill: "#fff6ef", fillTo: "#ffdcc7", fillAngle: 120, stroke: brand, radius: 16, shadowColor: brand, shadowY: 10, shadowBlur: 24, shadowOpacity: 0.25]
style .halo [shadowX: 0, shadowY: 0, shadowBlur: 18, shadowColor: green]
style .draft [dash: [8, 4, 2, 4], shadow: none]
style .channel [color: brand, weight: 3, dash: [2, 6], headSize: 1.6]

api "API" [class: card]
db "Orders" [tech: postgres, class: halo]
future "Reports" [class: draft]

api -> db : saves [class: channel]
db -> future
```

### Everything can be changed (`format 5`)

With `format 5`, the 13 diagram types can be dressed completely: the page, the zones, the boxes, the lines and each piece. The commands set the format on their own.

**The page:** `style page [ … ]`. There is only one, and it applies to the whole drawing.

| Property | What it does |
|---|---|
| `fill`, `fillTo`, `fillAngle` | the background, flat or gradient |
| `aura`, `auraTo` | two soft lights: one at the top left and one at the bottom right |
| `pattern`, `patternColor`, `patternSize` | a drawing on the background: `none`, `grid`, `dots`, `lines`, `cross` or `diagonal`, every `6` to `200` pixels |
| `patternMotion`, `auraMotion` | how the drawing and the lights move on their own: `none`, `drift` (they travel) or `pulse` (they fade in and out) |
| `speed` | how fast they move: `slow`, `normal` or `fast` |
| `pad` | space around the drawing, from `0` to `200` pixels |
| `textColor`, `subColor`, `font` | the texts that do not say otherwise |
| `accent` | the main color: lines, arrowheads, headers |
| `surface`, `stroke` | the background and soft lines of the pieces |
| `series` | up to 8 colors for the branches, bars and flows: `series: ["#22d3ee", "#f472b6"]` |

**The shape and light** of a box, a piece or a zone:

| Property | Values |
|---|---|
| `figure` | the outline: `rect`, `pill`, `ellipse`, `cut`, `hexagon`, `slant`, `tag`, `ticket` or `diamond`. It does not change what the box is |
| `glow`, `glowColor` | a glow from `0` to `40` pixels; without a color, that of the border or the line |
| `scale`, `rotate` | the size it is drawn at, from `0.25` to `4`, and the turn in degrees |
| `shiftX`, `shiftY` | how far it moves, from `-4000` to `4000` pixels. Connections follow a box moved, rotated or enlarged this way |
| `subColor`, `iconColor`, `iconFill`, `titleFill` | the secondary texts, the icon, its square and the background of a zone title |
| `titleCase`, `titlePlace` | the title of a zone: `upper` (uppercase) or `plain` (as you write it), and `inside`, `border` (on the border) or `above` |

**The lines:** `corner` curves their corners, from `0` to `64` pixels; `labelFill`, `labelStroke`, `labelColor`, `labelFont` and `labelSize` dress their label.

```
flow right format 5
title "A tool call"

style page [fill: "#05080f", aura: "#0e749055", auraTo: "#7e22ce45", pattern: grid, patternColor: "#67e8f90f", pad: 44, font: mono, textColor: "#e6edf7"]
style zone [fill: "#0b122066", stroke: "#1f3a4d", line: dashed, radius: 18, textColor: "#67e8f9"]
style node [fill: "#0a1a22", stroke: "#22d3ee", radius: 12, subColor: "#7fb0b8", iconColor: "#67e8f9", glow: 6]
style edge [color: "#22d3ee", corner: 18, end: open, labelFill: "#0a1220", labelStroke: "#1f3a4d", labelColor: "#a5f3fc"]
style .risk [fill: "#210d1c", stroke: "#f472b6", figure: hexagon, glowColor: "#ec4899"]

lane order "Order"
  user "User" [icon: user]
  plan "Planner" [icon: gear, sub: "picks the tool"]
lane permissions "Permissions"
  gate "Approval" [icon: lock, class: risk]

user -> plan : asks
plan -> gate : reviews [line: dashed, color: "#f472b6"]
```

The `look_apply` command puts on a complete look at once: `signal` (the one in the example), `blueprint`, `terminal`, `paper`, `pastel` or `ink`; `none` removes it. In the editor they are in **Ready looks**, with nothing selected.

### Transparency

A free color is written `"#rrggbb"` or, short, `"#rgb"`. With one more pair at the end it has transparency: `"#rrggbbaa"` (short `"#rgba"`), where `00` is invisible and `ff` is solid; `80` is half.

Only **backgrounds and borders** take it (`fill`, `fillTo`, `stroke` and, in `format 5`, `iconFill`, `titleFill`, `labelFill`, `labelStroke`, `patternColor`, `aura`, `auraTo` and `surface`). The other colors are solid: there a color with transparency, or the name of one, is an error. To make a whole element look fainter, use `opacity`; for a shadow, `shadowOpacity`.

```
architecture right format 2
color veil "#2f6db533"

api "API" [fill: veil, stroke: "#2f6db580"]
db "Orders" [fill: "#e0f2fe80"]
api -> db
```

### Names that do not exist

An undefined `class`, color, animation, packet or icon does not turn off the drawing: it is ignored and a warning appears. `validate`, the text editor and saving with the tools do report it as an error, with a suggestion.

### With the agent and the editor

The `style_rule` command creates, changes, renames, reorders and deletes styles and colors; `look_apply` puts on a complete look; `motion_define` does the same with animations and `packet_define` with packets and custom icons. `style` sets the `class` and any property of the table on elements. `explain_element` says which class each value comes from.

### In JSON

`format`, `colors` and `styles` go at the root. `order` is the place of the style: the highest wins. In the text it is the order of the lines.

```json
{
  "type": "architecture", "direction": "right", "format": 2,
  "colors": { "brand": "#c33c00" },
  "styles": { "node": { "order": 1, "shadow": "soft" }, ".critical": { "order": 2, "fill": "#fde8e8", "stroke": "brand" } },
  "nodes": [ { "id": "api", "title": "API", "class": "critical" }, { "id": "db", "title": "Orders" } ],
  "edges": [ { "from": "api", "to": "db", "weight": 3 } ]
}
```

### A new file in an older program

- **`.oak`**: an Oak older than styles marks an error on the first line, because it does not know `format`.
- **JSON**: it does not check `format`. If the new names and numbers are only inside `styles`, it draws the file **without** the new look and without warning. It rejects it if an element has a color with a custom name, the palette in `fill` or `stroke`, or if a connection or a free shape has a numeric `weight`. It can also reject it for an `own:` icon, a custom animation on a connection, the `scene` preset or a step that names no elements.

## 7. Free shapes and comments (all types)

The same two statements work in **any** type of diagram, not indented, anywhere in the body. The coordinates are those of the drawing (the same as in `positions`; see `docs/GUIDE.md`).

- **Shape:** `shape id type "Text" [attributes] @ x,y`. Types: `rect`, `ellipse`, `diamond`, `text`, `arrow`. Attributes: `width`, `height`, `color` (`teal`, `green`, `amber`, `red`, `gray`, `blue`; also as a flag: `[amber]`; or a free color `"#rrggbb"` in quotes), `fill` (soft fill; without `fill` only the border is drawn), `z` (stacking order, integer; 0 by default, higher = closer to the front; shared with nodes), `line`, `dash` and `weight` (line of the border or of the arrow), `radius`, `opacity`, `class`, `motion` (a custom animation), `textColor`, `font`, `fontSize`, `align`, `valign` (text style; in `arrow` only `textColor`, `font` and `fontSize` count), `shadow` with its detail and `rotate` (shadow and turn; they do not apply to `arrow`) and `group` (shapes with the same group move together; `"card/buttons"` is the group `buttons` inside `card`). A table or list (`table`, `list`) has its cells in `rows`, row by row: `shape t table [rows: [[Plan, Price], [Basic, 10]], header] @ 40,40`; `header` highlights the first row, `colWidths` and `rowHeights` give the sizes and `listStyle` (`none`, `bullet`, `number`) the list marker.
- **More shapes:** `triangle`, `right-triangle`, `pentagon`, `hexagon`, `octagon`, `star`, `cross`, `parallelogram`, `trapezoid`, `cloud`, `cylinder`, `cube`, `document`, `note`, `card`, `callout`, `callout-oval`, `callout-cloud`, `tape`, `heart`, `lightning`, `donut`, `no-symbol`, `frame`, `stick-figure`, `person`, `brace`, `bracket`, `swimlane`, `group-box`, `block-arrow`, `block-arrow-double`, `step`, `process-arrow`, `container`, `partial-rect`, `icon` (with `icon: db`) and, from UML, `subject`, `expansion-region`, `lifeline`, `activation`, `destroy`, `fragment`, `interaction-frame`, `gate`. Those that point to a side take `direction: right|left|up|down`; `partial-rect` takes `sides: [top, left]`; `fixed` keeps the proportion.
- **Arrow:** the end point goes after the position: `shape a1 arrow "text" [color: red] @ 40,140 -> 220,140`. With `from` and `to` it is attached to two elements (nodes, zones, tasks or other shapes) and follows them: `shape a2 arrow [from: r1, to: api, route: ortho] @ 40,140 -> 220,140`. `route`: `ortho`, `curved` or `straight` (default). `motion`, `speed` and `travel` move it, as on a connection, and `headSize` changes its arrowhead. It does not take `carry`.
- **Comment:** `comment id "Text" [on: elementId, by: Name, at: 2026-12-14T10:00:00Z, resolved] @ x,y`, with its replies indented: `reply "Text" [by: Name, at: …]`. Comments are **never** drawn on export; only the panel shows them.
- The text is also accepted at the end (`comment c1 @ 300,40 [on: api] "Is it ok?"`); the canonical form puts it before the attributes.

```
flow right
api "Core API"
db "Database"
api -> db : SQL

shape r1 rect "Review" [width: 160, height: 60, color: amber, fill, group: g1] @ 40,20
shape n1 text "Free note" @ 40,100
shape a1 arrow [color: red] @ 40,140 -> 220,140

comment c1 "Does this go on Cloud Run?" [on: api, by: Ana, at: 2026-12-14T10:00:00Z] @ 300,40
  reply "Yes, with min 1" [by: Luis]
```

## 7b. Animation (all types)

The `animate` block holds the playback script. It is not indented, works in any type of diagram, and in JSON it is the `animate` field.

- **Header:** `animate [preset] [duration] [loop|once]`. Presets: `build` (elements appear and accumulate), `walkthrough` (one step highlighted and the rest dimmed), `pulse` (everything visible and connections running) and, with `format 2` or `3`, `scene` (everything visible and only the actions move). The total duration takes `s` or `ms` (`8s`, `800ms`) and stretches or shrinks all times equally. Everything is optional.
- **Steps** (indented, one per line): `step a, b` reveals those ids. `step a -> c` also marks the connection (its ends count as ids of the step). A part without an id (a message, a branch, a series) is named by its JSON path: `step steps.2`. Optional at the end: `: Label` (the text shown under the drawing while the step lasts, in `build`, `walkthrough` and `scene`) and `hold 2s` (how long the step stays; without it, 1.7 seconds, or 2.6 with text).
- **Actions** (with `format 2` or `3`), indented below their step: send a packet, play an animation, change a look, show or hide. With them the step can have no ids: `step : "The order leaves"`. They are in **Animations, packets and actions**; those of `format 3`, in **Data, bodies and views (format 3)**.
- Without steps, the order is automatic: by the connections and, if there are none, top to bottom and left to right.

```
animate build 8s loop
  step api, db
  step api -> db : "SQL query" hold 2s
```

Equivalent JSON: `"animate": { "preset": "build", "durationMs": 8000, "loop": true, "steps": [{ "ids": ["api", "db"] }, { "ids": ["api", "db"], "edges": [{ "from": "api", "to": "db" }], "label": "SQL query", "holdMs": 2000 }] }`. A node named `animate` is declared with the `node` prefix.

## 7c. Animations, packets and actions (`motion`, `packet`, `icon`, `send`, `play`, `set`, `show`, `hide`)

All of this requires `format 2`; the new actions (`count`, `write`, `camera`, `insert`, `update`, `delete`, `select`, `data` and the gauge values in `set`) and the fields of a packet require `format 3` (see **Data, bodies and views (format 3)**). First define at the top of the file what will be used; then, inside `animate`, each step says what happens and in what order.

```
architecture right format 2
title "Checkout"

color brand "#c33c00"

style node [shadow: soft]
style .critical [fill: "#fde8e8", stroke: brand, weight: 2.5]
style .payment [color: brand, weight: 3.5, line: dashed]

motion heartbeat 600ms
  at 0% [scale: 1]
  at 50% [scale: 1.1, ease: out]
  at 100% [scale: 1]

packet order "Order" [color: amber, size: 20]
packet receipt [color: green]

app "App" [tech: react]
api "API" [tech: nestjs, class: critical]
db "Orders" [tech: postgres]

app -> api : Pays [class: payment]
api -> db : Saves

animate scene loop
  step : "The order leaves"
    send order app -> api [over: 1s]
      play heartbeat on api
      send order api -> db [over: 800ms]
        set db [fill: "#e3f4e1", over: 300ms]
  step : "The receipt comes back" hold 2s
    send receipt db -> api -> app
```

It reads like this: the order reaches the API; when it arrives, the API beats and another order leaves for the database; when that one arrives, the database turns green. The first step lasts 1000 + 800 + 300 = 2100 ms and the second, 2000 ms.

Three complete scenes to copy: `examples/pedido-con-paquetes.oak`, `examples/incidente-con-alarma.oak` and `examples/despliegue-sin-corte.oak`.

### `motion`: a custom animation

`motion name duration` and, below, one point per line: `at 50% [properties, ease: …]`. With `format 3` it can also have `[burst: N]` after the duration: `motion explosion 900ms [burst: 14]` makes 4 to 40 sparks come out from the center of the piece.

- The points go in order, from `0%` to `100%`, without repeats; they accept decimals (`at 12.5%`). What a point does not name is calculated between its neighbors. If `0%` or `100%` is missing, what the piece shows at that moment applies.
- `ease` says how it **arrives** at that point: `linear`, `in` (starts slowly), `out` (brakes at the end), `smooth` (both; it is the normal one), `back` (overshoots a little and returns) or a custom curve of four numbers, `ease: [0.2, 0.9, 0.3, 1.2]`: the first and third from 0 to 1, the others from -2 to 3.
- `none`, `dashes`, `dot` and `glow` are Oak names: they cannot be defined.
- `scale`, `rotate`, `x` and `y` move only the drawing: neither the saved box nor the route of its arrows changes. `rotate` adds to the fixed turn. With `format 3`, `scaleX` and `scaleY`, from -4 to 4, change the width and the height separately and multiply `scale`.

There are two ways to use it. **Always**: `[motion: heartbeat]` on a piece or in a style; it repeats endlessly even if the file has no `animate`. **At one moment**: `play heartbeat on api` inside a step.

What each piece can change:

| Property | Box | Free shape | Connection | er and class relation | Free arrow | Changes |
|---|---|---|---|---|---|---|
| `scale`, `scaleX`, `scaleY`, `rotate`, `x`, `y` | yes | yes | — | — | — | gradually |
| `opacity`, `weight` | yes | yes | yes | yes | yes | gradually |
| `fill`, `stroke`, `textColor` | yes | — | — | — | — | gradually |
| `color` | — | yes | yes | yes | yes | gradually |
| `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`, `radius` | yes | yes | — | — | — | gradually |
| `blur`, `glow` | yes | yes | — | — | — | gradually |
| `shadow` | yes | yes | — | — | — | at once, only in `set` |
| `dash`, `line` | yes | yes | yes | — | yes | at once, only in `set` |
| `fillTo` | yes | — | — | — | — | at once, only in `set` |

`scale` goes from 0 to 4, `scaleX` and `scaleY` from -4 to 4, `rotate` from -3600 to 3600 degrees, `x` and `y` from -4000 to 4000 pixels, `blur` from 0 to 12 and `glow` from 0 to 24, both with `format 4`; the rest, as in a style. Zones, lanes and namespaces only change their `opacity`.

An animation can mix properties: each piece takes only its own. It is an error to use it where it changes nothing, and also to give `set` a property that the piece does not have.

```
motion alarm 800ms
  at 0% [shadowColor: red, shadowX: 0, shadowY: 0, shadowBlur: 0, shadowOpacity: 0.9]
  at 100% [shadowBlur: 40, shadowOpacity: 0, ease: out]
motion shake 400ms
  at 0% [x: 0]
  at 25% [x: -5, rotate: -1]
  at 75% [x: 5, rotate: 1]
  at 100% [x: 0, rotate: 0]
```

### `packet`: what travels along a connection

`packet name "Text" [attributes]`. The text and the attributes are optional: with nothing it is a colored dot. In a `pill` the text goes inside; in the other figures, inside if it fits (`$`, `OK`) and above the line if not.

| Attribute | Values |
|---|---|
| `shape` | `circle` (default), `square`, `diamond`, `hexagon`, `pill` or `none`, which leaves only the icon |
| `icon` | any Oak icon or a custom one, `own:box`; the shape stays behind |
| `color`, `textColor` | one color for the shape and another for what it holds |
| `size` | from `6` to `64` pixels; `14` if not written |
| `trail` | flag: leaves a trail of the same color |

With `format 3` a packet adds `open`, `headers`, `body` and its indented fields (`name: value [private]`); they are in **Data, bodies and views (format 3)**.

A packet travels once with `send`, inside a step, or moves all the time with `carry` on the connection:

```
flow right format 2
packet datum [color: teal, size: 10, trail]
read "Read"
save "Save"
read -> save [carry: datum, every: 900ms, speed: fast]
```

### `icon`: a custom icon

`icon box "<svg viewBox='0 0 24 24'>…</svg>"` and it is used with `[icon: own:box]` on a box or a packet. The usual way is to drop an `.svg` file on the editor, which writes the line. By hand, use single quotes inside the SVG so that you do not have to write `\"`.

Only shapes and gradients remain (`g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `linearGradient`, `radialGradient`): texts, images, style sheets and links are removed. Use `currentColor` so that it takes the color of the piece. A malformed SVG, one with more than 500 elements or one without `viewBox` or size is rejected entirely.

### The actions of a step

| Action | What it does |
|---|---|
| `send order app -> api -> db` | the packet travels along those connections and disappears on arrival |
| `play heartbeat on api`, `play shine on app -> api` | plays an animation there |
| `set api [fill: green]`, `set app -> api [color: red]` | changes the look and leaves it that way until the end of the loop |
| `show api, app -> api [with: grow]` | makes those pieces appear |
| `hide api [with: slide-down]` | makes them disappear |
| `count sales 0 -> 1000 [before: "$", after: " CLP", with: up]` | the number in the title of a box or shape (`format 3`) |
| `write order "Paid" [with: fade]` | changes the subtitle of a box, its title with `on: title`, or the text of a shape (`format 3`) |
| `camera api [zoom: 1.6, cut]`, `camera all`, `camera follow order [zoom: 1.6]` | what the player shows (`format 3`) |
| `insert orders 1013, T-shirt, …` | adds a row to a `dataset` (`format 3`) |
| `update orders 1012 [status: paid]` | changes cells of the row with that key (`format 3`) |
| `delete orders 1013` | removes the row (`format 3`) |
| `select orders [status: paid]` | marks the rows that match and dims the rest until the next step (`format 3`) |
| `data order "POST /charges" [id: 1042, token: none]` | changes the title and fields of a packet (`format 3`) |
| `value stock 2` | changes a scenario value and its label (`format 3`) |
| `set api [cpu: 80, over: 3s]` | besides the look, moves the gauges of the box (`format 3`) |

The new actions are explained in **Data, bodies and views (format 3)**.

**Indentation rules.** Actions at the same level start together. One that is indented further starts **when the one above ends**:

- **Chain**: what goes below a `send` happens when the packet arrives. This way a packet makes a box beat, paints it or turns into another one.
- **Split**: two `send` below the same `send`.
- **Join**: two `send` at the same level, and what follows in the next step, which waits for the longest one.

Options go in brackets, at the end; in `set`, next to the properties. Times take `s` or `ms`:

| Option | Where | What it says | Without it |
|---|---|---|---|
| `over` | all | how long it lasts: the whole trip in `send`, **one** repetition in `play`, the change in the others | `value`, 400 ms; `send`, 900 ms per leg; `play`, as long as its animation; `set`, 250 ms; `show` and `hide`, 400 ms |
| `delay` | all | how long it waits before starting | 0 |
| `ease` | all except `play`, `write`, `value` | the curve of the trip or of the change, as in `motion` | `smooth` |
| `count`, `every` | `send` | how many packets leave and how often | 1 and 200 ms |
| `times` | `play` | how many times it repeats | 1 |
| `with` | `show`, `hide`, `count`, `write` | the transition (`fade`, `grow`, `draw`, `slide-…`; in `count`: `up`, `wheel`, `jump`; in `write`: `fade`, `type`, `flip`) | `fade`; in `count`, `up` |
| `zoom`, `cut` | `camera` | zoom from 1 to 4 and immediate change | 1.6 and false |

A `send` ends when the **last** packet arrives: `delay + (count - 1) × every + over`. A `play`, at `delay + times × over`. A step with actions lasts until the last one ends, or its `hold` if it is longer.

Transitions of `with`: `fade`, `grow` (grows from the center), `draw` (the line is drawn; connections only) and `slide-left`, `slide-right`, `slide-up`, `slide-down` (it moves 24 pixels to that side while it appears or leaves). Only boxes and free shapes grow or move: on a connection, a free arrow, a zone, a lane or a namespace, `grow` and the `slide-…` ones look like `fade`.

- **How a piece starts.** Its first action decides: if it is `show`, it starts hidden. A connection that no `show` or `hide` names follows its two boxes: it is drawn with the last one to appear, or with the first `send` that runs along it, and leaves with the first one that is hidden. If a `set` changes its `opacity`, it is in your hands. In the still image everything is always visible.
- **Which connection.** `a -> b` is the first one in the file in that direction; if there is none, the first one in reverse, and the packet runs along it backwards. A `send` does not use free arrows; in `play`, `set`, `show` and `hide` a free arrow is named by its id.
- **Which piece.** An id is looked up first among the boxes, then among the zones, lanes and namespaces, and last among the free shapes.
- A `send` with several legs splits its time by the length of each one, and is not visible while it crosses the box in the middle.
- Gantt, sequence, mindmap, gitgraph, chart and wireframe have no connections of this type: there `send` is an error, and the other actions work for free shapes. With `format 3`, in `sequence` packets travel along the messages.
- **`sequence` messages** (with `format 3`): send number n from `a` to `b` takes message number n from `a` to `b`, also inside blocks. They are counted by their start time and, on a tie, by file order; after the last one it goes back to the first. Each leg of a path counts for its own pair and `count` is a single send. If there are no messages in that direction, those of the other direction are used, in reverse. Each loop, scenario and tap counts from the first. `play`, `set`, `show` and `hide` on `a -> b` name the first message.

```
architecture right format 2
packet payment [icon: payment, color: teal, size: 26]
packet ack "OK" [color: green, shape: pill]

web "Web"
api "API"
bank "Bank"
mail "Mail"
web -> api
api -> bank
api -> mail

animate scene loop
  step : "The payment splits"
    send payment web -> api
      send payment api -> bank [ease: out]
        send ack bank -> api [delay: 200ms]
      show mail [with: slide-right]
        show api -> mail [with: draw, over: 600ms]
  step : "Three mails in a row"
    send ack api -> mail [count: 3, every: 300ms]
      set mail [stroke: green, weight: 2.5, over: 600ms, ease: back]
```

### Which one wins when two things change the same thing

Each property of each piece shows the highest active layer. From bottom to top:

1. Its look, with its styles.
2. Its continuous animation (`[motion: …]`).
3. `set`, `show` and `hide`: from when they start to the end of the loop.
4. `play`: only while it lasts. When it ends, what is below shows again.

Within a layer, the action that started later wins; if they started together, the one written later. A `set` starts from the value that is visible when it begins.

### Actions with each preset

Without a preset, a file with actions uses `scene`.

| Preset | What happens |
|---|---|
| `scene` | everything in view; only the actions move |
| `build` | what the step and its actions name appears when the step starts; if something appears, the actions wait 480 ms |
| `walkthrough` | the step is highlighted and the actions run inside it |
| `pulse` | it has no steps: the actions do not run |

### Which files show it

The editor, the animated SVG, the HTML, GIF, WebP, WebM and MP4 show the same thing at the same instant. PNG, PDF and the still SVG show the complete drawing, before the first action and without packets; so does anyone who asks for reduced motion on their computer. The frame grows so that everything that moves fits. GIF, WebP, WebM and MP4 have 20 frames per second up to a 20-second loop, 10 up to 40 and 5 up to 60: something that lasts less than two frames may not be seen. With `once` and actions, GIF and WebP play a single time.

What never stops (`every` and the duration of a custom animation) runs at the times you write, and a GIF or a video lasts until everything starts again together: about 2 seconds at minimum. If in 20 seconds the times do not meet on a whole frame, Oak changes them by 2 % at most so that the loop closes. If that is not enough, it tries the same up to 40 seconds and then up to 60. And if they would meet even later, it changes them as little as it can. With steps, or with a total duration written in `animate`, that duration rules and what never stops goes a little faster or slower to fit in it, but the loop is never shorter than the slowest `every` or animation.

Connections without their own motion are the exception. In a file without `animate`, animated outputs show them running, with moving dashes; in the HTML they stay still and only what has `motion` or `carry` moves.

### What does not exist

When drawing, an undefined packet is a dot, one with an icon that does not exist is drawn without it, a `play` without its animation does nothing and an action without its piece is not drawn, but what is indented below it still runs on time. `validate`, the text editor and saving with the tools report it as an error, with a suggestion.

### Limits

Exceeding one is an error on its line or a warning, never a silent cut.

| Thing | Maximum |
|---|---|
| Animations and packets | 100 of each per file |
| Points of an animation | 20 |
| Duration of an animation | from 100 ms to 60 s |
| Actions | 200 per diagram, in 8 levels |
| Legs of a `send` | 12 |
| Packets on screen at once | 60 |
| `count` and `times` | 600 |
| Changes written in one loop, counting each repetition of each piece | 200,000; what goes past that is warned and only its first times are drawn |
| A loop with actions | 60 s |
| Custom icons | 40 per file, 32 KB each and 256 KB in total |

Packets that move all the time (`carry`) do not count toward the 60 on screen.

### In JSON

`motions`, `packets` and `icons` go at the root, next to `colors` and `styles`; the actions, in `actions` of each step, and what is indented, in `then`. Times are whole milliseconds. `on` is an id or `{ "from", "to" }`; in `show` and `hide`, a list. A `motion` point takes `scaleX` and `scaleY`, and the animation has `burst` if it asks for it. The actions of `format 3` have their own fields: `count {on, from, to, before?, after?, with?}`, `write {on, text, part?, with?}`, `camera {to?|follow?, zoom?, cut?}`, `insert {data, row}`, `update {data, key, cells}`, `delete {data, key}`, `select {data, where}`, `data {packet, title?, fields}`, `value {data, to}` and `set {…, metrics?}`. Full table in `docs/GUIDE.md` and in **Data, bodies and views (format 3)**.

```json
{
  "type": "architecture", "direction": "right", "format": 2,
  "motions": { "heartbeat": { "durationMs": 600, "frames": [ { "at": 0, "scale": 1 }, { "at": 50, "scale": 1.1, "ease": "out" }, { "at": 100, "scale": 1 } ] } },
  "packets": { "order": { "label": "Order", "color": "amber", "size": 20 } },
  "nodes": [ { "id": "app", "title": "App" }, { "id": "api", "title": "API" } ],
  "edges": [ { "from": "app", "to": "api" } ],
  "animate": { "preset": "scene", "loop": true, "steps": [
    { "label": "The order leaves", "actions": [
      { "do": "send", "packet": "order", "path": ["app", "api"], "overMs": 1000, "then": [
        { "do": "play", "motion": "heartbeat", "on": "api" },
        { "do": "set", "on": { "from": "app", "to": "api" }, "look": { "color": "green" }, "overMs": 300 }
      ] }
    ] }
  ] }
}
```

### With the agent and the editor

`animation_edit` adds, changes, moves, indents and removes actions inside steps; `motion_define` and `packet_define` make the animations, packets and icons. When you rename an element its actions follow it, and when you delete it they go with it.

### To make it understandable

- One idea per step, with a short text. Three to six steps are almost always enough.
- Motion tells something: a packet is a piece of data, a heartbeat is that something received, a color change is that something is now different. What tells nothing stays still.
- Leave a `hold` of 2 to 4 seconds on the last step, so that there is time to read before it starts again.

## 7d. Data, bodies and views (format 3)

`format 3` goes on the first line (`architecture right format 3`) and brings all of `format 2` and also data tables, bodies, packet fields, endpoints, scenarios, `on tap`, traces, latencies, live tables, gauges, heat maps, new actions, charts with data, `sankey` and `topic`. Without `format 3`, a new word is still the name of a box and no old file changes.

The new definitions (`dataset`, `body`, `scenario`, `on`, `trace`, `heat`) and `data` in a chart or a `sankey` take the start of the line: write a box with that name with the `node` prefix (`node data "Datum"`). A `word -> x` line is still a connection. The columns of a `dataset`, the fields of a packet and the ids of definitions can be any word or quoted text.

Three complete examples to copy: `examples/compra-con-datos.oak`, `examples/compra-con-escenarios.oak` and `examples/compra-interactiva.oak`.

### `dataset`: a data table

```
architecture right format 3
dataset orders "Test orders"
  columns id number, product text, paid bool
  row 1001, Sneakers, true
  row 1002, "T-shirt, blue", none

api "API"
```

- `dataset id ["Title"]`, and below it `columns name type, …` and one row per line: `row cell, cell, …`.
- Types: `text` (the default), `number` and `bool`. `none` is `null`; quoted `"none"` is the text. A text that looks like a number stays text if the column is `text`.
- The first column is the row key: it cannot be empty or repeated. A row with a different number of cells, a cell of another type, a repeated column or a repeated key is an error. Limits: 20 datasets, 30 columns and 500 rows in each one.
- The still image shows the data of the start. Live tables, charts and gauges read it; the `insert`, `update`, `delete` and `select` actions change it during playback.

```json
{
  "type": "architecture", "format": 3,
  "datasets": {
    "orders": {
      "title": "Test orders",
      "columns": [ { "name": "id", "type": "number" }, { "name": "product", "type": "text" }, { "name": "paid", "type": "bool" } ],
      "rows": [ [1001, "Sneakers", true], [1002, "T-shirt, blue", null] ]
    }
  },
  "nodes": [ { "id": "api", "title": "API" } ],
  "edges": []
}
```

### `body`: the text of a message

```
architecture right format 3
client "Client"
api "API"
client -> api : POST /orders [body: order]

body order json [type: "application/json", title: "Order"] """
{ "id": 1 }
"""
```

- `body id format ["…"] """` and the text on the lines that follow; the closing `"""` goes alone on its line. Everything between the quotes is raw text: there are no comments or escapes, empty lines are kept and `\r\n` is read as `\n`.
- Formats: `json`, `xml`, `yaml`, `csv`, `form`, `multipart`, `sql`, `graphql` and `text`. Optional attributes: `type` (MIME type) and `title`. Limits: 100 bodies of 64 KB each.
- If the text has a `"""` line, the block does not work: write it as quoted text after the format, `body x text "a\n\"\"\"\nb"`, and the reader accepts it the same way.
- Use it with `[body: order]` on a connection, a sequence message, an endpoint or a packet. A name that does not exist is treated like a `class` that does not exist: when drawing it is ignored with a warning, and `validate` reports it as an error.
- The still image shows the complete diagram; the body opens in the player panel, it is never drawn in full on top.

```json
{
  "type": "architecture", "format": 3,
  "bodies": { "order": { "format": "json", "type": "application/json", "title": "Order", "text": "{ \"id\": 1 }" } },
  "nodes": [ { "id": "client", "title": "Client" }, { "id": "api", "title": "API" } ],
  "edges": [ { "from": "client", "to": "api", "label": "POST /orders", "body": "order" } ]
}
```

### Packet fields

```
architecture right format 3
packet order "POST /orders" [open: arrive, headers]
  product: "Sneakers"
  total: 45990
  token: "tok_9f2" [private]
client "Client"
api "API"
client -> api

animate scene loop
  step : "The order goes out"
    send order client -> api
  step : "The API answers with other data" hold 2s
    data order "POST /charges" [id: 1042, token: none]
```

- The indented lines under `packet` are its fields: `name: value`, where `value` is one cell (text, number, `true`, `false`, `none`). `[private]` marks a private field: it is drawn as `•••` and its value is never written in the SVG. A field with the name of a secret (`password`, `token`…) is hidden in the same way even without `[private]`. Up to 12 fields, with no repeated names.
- `[open: arrive, headers]` makes the packet open when it arrives and shows its headers: `Content-Type` comes from the packet body, and `Authorization` only appears if a field is named like `token` or `authorization`. The headers need a call title (`POST /orders`). `open: always` (or plain `open`) keeps it open. `body: name` gives it a body defined with `body`.
- The action `data order "POST /charges" [id: 1042, token: none]` changes the title and the fields of the packet from that moment on; `none` removes a field.
- JSON: `packets[id]` holds `fields: [{ name, value, private? }]`, `open: "arrive" | "always"`, `headers` (boolean) and `body`. The still image does not open packets.

### Endpoints and latency

```
architecture right format 3
client "Client"
api "API"
  endpoint create POST /orders [status: 201, body: order, note: "Creates an order"]
  endpoint list GET /orders
body order json "{\"id\": 1}"
client -> api : POST /orders [latency: 20ms]
```

- An `endpoint` is a child line of a box: `endpoint id METHOD path [status, body, note]`. Methods: `GET POST PUT PATCH DELETE HEAD OPTIONS WS GRPC EVENT`. Up to 12 per box. `status` goes from 100 to 599. Name the row id as `api.create` in a connection, a `send`, a `play` and a `set`.
- JSON: on the node, `endpoints: [{ id, method, path, status?, body?, note? }]`.
- `api -> db [latency: 20ms]` puts the latency of the call on the connection; it is drawn as small text over the line. JSON: `latencyMs`. It goes from 0 to 3 600 000 ms (one hour). Traces use it.

```json
{
  "type": "architecture", "format": 3,
  "bodies": { "order": { "format": "json", "text": "{\"id\": 1}" } },
  "nodes": [
    { "id": "client", "title": "Client" },
    { "id": "api", "title": "API", "endpoints": [ { "id": "create", "method": "POST", "path": "/orders", "status": 201, "body": "order", "note": "Creates an order" } ] }
  ],
  "edges": [ { "from": "client", "to": "api", "label": "POST /orders", "latencyMs": 20 } ]
}
```

### The new actions

The new actions require `format 3`, go in the same place as those of `format 2` and accept `delay`, `over`, `ease` and the indentation that chains, splits and joins (see **The actions of a step** in 7c).

| Action | What it does |
|---|---|
| `count sales 0 -> 1000 [before: "$", after: " CLP", with: up]` | counts up the number in the title of a box or shape. `with`: `up` (default), `wheel`, `jump`. Lasts 1200 ms if `over` is not given. The thousands separator is that of the document language. JSON: `{ "do": "count", "on": "sales", "from": 0, "to": 1000, "before": "$", "after": " CLP", "with": "up" }` |
| `write order "Paid" [with: fade]` | changes the subtitle of a box, its title with `[on: title]`, or the text of a free shape. `with`: `fade` (default), `type`, `flip`. Lasts 500 ms if `over` is not given. JSON: `{ "do": "write", "on": "order", "text": "Paid", "part": "subtitle", "with": "fade" }` |
| `camera api [zoom: 1.6, cut]`, `camera all`, `camera follow order [zoom: 1.6]` | what the player shows: one piece, the whole diagram or the packet of the next `send` with that name until it arrives. `zoom` goes from 1 to 4 (1.6 by default); `cut` changes at once, without animation; lasts 800 ms if `over` is not given. JSON: `{ "do": "camera", "to": "api", "zoom": 1.6, "cut": true }` (without `to` or `follow` it is `camera all`; with `follow`) |
| `insert orders 1013, T-shirt, none, 9` | adds a row to the `dataset`; it shows in all the tables and charts that display it. JSON: `{ "do": "insert", "data": "orders", "row": [1013, "T-shirt", null, 9] }` |
| `update orders 1012 [status: paid]` | changes cells of the row with that key. JSON: `{ "do": "update", "data": "orders", "key": 1012, "cells": { "status": "paid" } }` |
| `delete orders 1013` | removes the row with that key. JSON: `{ "do": "delete", "data": "orders", "key": 1013 }` |
| `select orders [status: paid]` | marks the rows that meet the condition and dims the others until the next step. JSON: `{ "do": "select", "data": "orders", "where": { "status": "paid" } }` |
| `data order "POST /charges" [id: 1042, token: none]` | changes the title and the fields of a packet; `none` removes a field. JSON: `{ "do": "data", "packet": "order", "title": "POST /charges", "fields": { "id": 1042, "token": null } }` |
| `value stock 2` | in a step of a `scenario`, changes one of its data: its label takes the new value and turns orange. Under `on tap` it changes the data of the scenario just shown. In `animate` it is an error: there is no data there. Lasts 400 ms if `over` is not given; it takes no `ease`. JSON: `{ "do": "value", "data": "stock", "to": 2 }` |
| `set api [cpu: 80, over: 3s]` | besides the look, moves the gauges of the box. JSON: `{ "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 }, "overMs": 3000 }` |

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "orders": { "columns": [ { "name": "id", "type": "number" }, { "name": "product", "type": "text" }, { "name": "status", "type": "text" } ], "rows": [ [1012, "Sneakers", "pending"] ] } },
  "motions": { "explosion": { "durationMs": 900, "burst": 14, "frames": [] } },
  "packets": { "order": { "label": "POST /orders", "fields": [ { "name": "id", "value": 1012 } ] } },
  "nodes": [ { "id": "api", "title": "API", "meter": "cpu", "value": 40, "unit": "%" } ],
  "edges": [],
  "animate": { "preset": "scene", "steps": [
    { "actions": [ { "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 } }, { "do": "update", "data": "orders", "key": 1012, "cells": { "status": "paid" } } ] },
    { "actions": [ { "do": "camera", "to": "api", "zoom": 1.6 }, { "do": "write", "on": "api", "text": "Done" }, { "do": "data", "packet": "order", "title": "POST /charges" } ] }
  ] }
}
```

### `on tap`: tap a piece

```
architecture right format 3
packet order "Order"
api "API"
db "Orders"
api -> db

on tap api [hint: ring]
  send order api -> db
    camera db
```

- `on tap id [hint: ring|hand|none]` and, below it, the actions that run when that piece is tapped. One `on tap` per piece; the default `hint` is `ring` and the ring is marked with a shape, not only with color. It works in the editor, in the exported HTML and in the viewer, with mouse, touch or keyboard (Enter or Space on the piece).
- While something is playing, a tap waits: it is not lost and it never runs twice. The still image does not show the hint.
- JSON: `taps: [{ on, hint?, actions }]`.

```json
{
  "type": "architecture", "format": 3,
  "packets": { "order": { "label": "Order" } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "db", "title": "Orders" } ],
  "edges": [ { "from": "api", "to": "db" } ],
  "taps": [ { "on": "api", "hint": "ring", "actions": [ { "do": "send", "packet": "order", "path": ["api", "db"], "then": [ { "do": "camera", "to": "db" } ] } ] } ]
}
```

### `scenario`: cases with their expected result

```
architecture right format 3
packet post "POST /orders"
packet r503 "503"
packet r201 "201"
client "Client"
api "API"
db "Orders"
client -> api
api -> db

scenario outage "Database down" [expect: 503]
  data card: good, db: down
  step : "The customer buys"
    send post client -> api [over: 800ms]
      send post api -> db [over: 800ms]
  step : "It answers 503, exactly as expected" hold 2400ms
    send r503 api -> client [over: 800ms]

scenario normal "Normal purchase" [expect: 201]
  data stock: 3, reservations: 1 [on: db]
  data total: 46 [travels: true]
  data currency: CLP
  step : "Purchase" hold 2s
    send post client -> api
      value total 54
      send post api -> db
        value stock 2
          send r201 api -> client
```

- `scenario id ["Title"] [expect: text or number]` and below it `data key: value, …` lines (optional) and `step …` steps the same as those of `animate`, with their actions. They go after the drawing, not indented. Up to 20 scenarios, with no repeated ids.
- `data` says which values the scenario starts with. They are read in a note below the drawing and, if you say where, also in the drawing:
  - `data stock: 3 [on: db]` puts the datum in a label on the bottom edge of that box (or shape, zone or endpoint), from the first instant.
  - `data total: 46 [travels: true]` puts it over each packet that a `send` carries, with the value of that moment.
  - A datum shows in only one place: `on` and `travels` do not go together. The data of one line share their place; for another place, write another `data` line. Without a place, the datum stays only in the note.
  - A datum with a private name (see **Privacy**) is drawn as `•••`.
- `value stock 2`, in a step, changes the datum from that moment on (see **The new actions**).
- The player lets you pick one or run them all in a row. With `expect`, it looks at the label of the last packet that reaches the piece that sent the first one: if it matches — a number counts as a whole word, `503 Service unavailable` answers `503` — it is marked "as expected"; if not, "not as expected". The mark has text and a shape, not only color.
- The still image does not show scenarios or their marks. An animated format shows one with `render file.oak --formats gif --scenario id`.
- JSON: `scenarios: [{ id, title?, expect?, data?, seen?, steps }]`. `seen` says where each datum of `data` shows: `{ "stock": { "on": "db" }, "total": { "travels": true } }`; one without a place does not go in `seen`.

```json
{
  "type": "architecture", "format": 3,
  "packets": { "post": { "label": "POST /orders" }, "r503": { "label": "503" } },
  "nodes": [ { "id": "client", "title": "Client" }, { "id": "api", "title": "API" }, { "id": "db", "title": "Orders" } ],
  "edges": [ { "from": "client", "to": "api" }, { "from": "api", "to": "db" } ],
  "scenarios": [
    { "id": "outage", "title": "Database down", "expect": 503, "data": { "card": "good", "stock": 3, "total": 46 }, "seen": { "stock": { "on": "db" }, "total": { "travels": true } }, "steps": [
      { "label": "The customer buys", "actions": [ { "do": "send", "packet": "post", "path": ["client", "api"], "then": [ { "do": "send", "packet": "post", "path": ["api", "db"] }, { "do": "value", "data": "stock", "to": 2 } ] } ] }
    ] }
  ]
}
```

### Latencies and `trace`

```
architecture right format 3
client "Client"
api "API"
catalog "Catalog"
cart "Cart"
client -> api [latency: 40ms]
api -> catalog [latency: 120ms]
api -> cart [latency: 60ms]

trace "GET /home" [limit: 250ms]
  client -> api
    api -> catalog
    api -> cart
```

- `api -> db [latency: 20ms]` puts small text with the latency on the line; JSON `latencyMs`. Duration in the bars: children of the same level run together; a deeper level starts when the one above calls it. The time of a call is its own latency plus the longest chain of its children that run one after another.
- `trace "Title" [limit: 250ms]` and, below it, `source -> target` calls, with their children indented further. The bars go below the drawing, with the total and the limit; the calls that decide the total are marked with a shape and a text, not only with color. Up to 200 calls, 20 levels and a limit from 1 ms to one hour.
- It works in `architecture` and in `flow`, and uses their connections. The still image shows the complete trace.
- JSON: `traces: [{ title, limitMs?, calls: [{ from, to, calls? }] }]`.

```json
{
  "type": "architecture", "format": 3,
  "nodes": [ { "id": "client", "title": "Client" }, { "id": "api", "title": "API" }, { "id": "catalog", "title": "Catalog" }, { "id": "cart", "title": "Cart" } ],
  "edges": [
    { "from": "client", "to": "api", "latencyMs": 40 },
    { "from": "api", "to": "catalog", "latencyMs": 120 },
    { "from": "api", "to": "cart", "latencyMs": 60 }
  ],
  "traces": [ { "title": "GET /home", "limitMs": 250, "calls": [ { "from": "client", "to": "api", "calls": [ { "from": "api", "to": "catalog" }, { "from": "api", "to": "cart" } ] } ] } ]
}
```

### Live table

```
architecture right format 3
dataset orders "Orders"
  columns id number, product text, total number, status text
  row 1001, Sneakers, 45990, paid
  row 1002, T-shirt, 12990, pending

api "API"
db "Orders" [table: orders, show: [id, product, total, status], rows: 6]
api -> db
```

- A box shows the rows of a `dataset`: `[table: orders, show: [id, product, total, status], rows: 6]`. `rows` goes from 1 to 20 (5 by default); `show` picks the columns (the first 4 if not written).
- New rows go at the end; the last `rows` are shown, and if there are more, "and N more" is written at the top. A free shape uses `table`, `show` and `rows: 3` in the text; in JSON, a node takes `table`, `show` and `rows`, and a shape takes `table`, `show` and `tableRows`.
- The still image shows the data of the start; during the scene it follows the `insert`, `update`, `delete` and `select` actions.

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "orders": { "title": "Orders", "columns": [ { "name": "id", "type": "number" }, { "name": "product", "type": "text" }, { "name": "total", "type": "number" }, { "name": "status", "type": "text" } ], "rows": [ [1001, "Sneakers", 45990, "paid"], [1002, "T-shirt", 12990, "pending"] ] } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "db", "title": "Orders", "table": "orders", "show": ["id", "product", "total", "status"], "rows": 6 } ],
  "edges": [ { "from": "api", "to": "db" } ]
}
```

### Gauges

```
architecture right format 3
packet query
api "API" [meter: cpu, meterAs: bar, value: 40, warn: 70, crit: 85, max: 100, unit: "%"]
db "Orders" [meter: cpu, meterAs: dial, value: 62, warn: 70, crit: 85, max: 100, unit: "%"]
api -> db

animate scene loop
  step : "Load goes up" hold 2s
    send query api -> db
      set api [cpu: 80, over: 3s]
      set db [cpu: 92, over: 3s]
```

- A box takes one gauge: `[meter: cpu, meterAs: bar, value: 40, warn: 70, crit: 85, max: 100, unit: "%"]`. `meterAs`: `bar` (default), `dial`, `line` or `number`. The state is said with a word in addition to the color. `max` is greater than 0.
- `set api [cpu: 80, over: 3s]` moves the gauge named `cpu`; it can go together with look properties: `set api [fill: red, cpu: 80]`. JSON: the node holds `meter`, `meterAs`, `value`, `warn`, `crit`, `max` and `unit`; `set` holds `metrics: { "cpu": 80 }`.
- The still image shows the initial value.

```json
{
  "type": "architecture", "format": 3,
  "nodes": [ { "id": "api", "title": "API", "meter": "cpu", "meterAs": "bar", "value": 40, "warn": 70, "crit": 85, "max": 100, "unit": "%" }, { "id": "db", "title": "Orders" } ],
  "edges": [ { "from": "api", "to": "db" } ]
}
```

### The data query (`data`)

- A chart or a `sankey` reads a `dataset` with `data orders [by: product, sum: total, split: status]`, not indented, inside its body. JSON: `data: { from, by?, sum?, count?, avg?, split?, x?, y?, color?, size?, max?, steps?, sort?, top? }`.
- Fields: `from` (the dataset), `by` (the column of the categories), `sum` or `avg` (the column that is summed or averaged), `count` (boolean; without `sum` or `avg` it also counts rows), `split` (separates the series), `x` and `y` (points of a `scatter`), `color` (group of a `scatter`, value of a `heatmap` or color of the bands of a `sankey`), `size` (size of the point), `max` (color cap of a `heatmap`), `steps` (from 2 to 30 steps of a funnel or columns that a `sankey` goes through), `sort` (`value` or `name`) and `top` (from 1 to 500; the rest is grouped into "Other" at the end).
- Use only one of `sum`, `avg` or `count`. A `none` in a number column does not count: it is skipped. With `data`, do not use `categories`, `series`, `points` or `matrix`. A column that does not exist or is not numeric is an error that says which one.
- `sort: value` orders from highest to lowest total; `sort: name` by name. On a text axis the categories come out as they appear; on a number or date axis, sorted.

### The new charts and data in a chart

- First line `chart bar|hbar|stacked|line|area|pie|donut|combo|scatter|radar|funnel|heatmap format 3`, or else `data ...` in the body. The usual types are 7; the new ones are `combo`, `scatter`, `radar`, `funnel` and `heatmap`.
- **By hand**: `categories` and `series` as usual; a `scatter` uses one line per point, `points 9, 45990, paid [size: 3, label: "Very paid"]` (`x, y, group [size, label]`). JSON: `points: [{ x, y, group?, size?, label? }]`. A `heatmap` by hand uses `categories` as columns and each `series` as a row; in JSON it also accepts `matrix: { x, y, values }`.
- **With data**: `data orders [by: product, sum: total, split: status]`; the chart draws what the query returns.
- `combo`: bars of the series and a line with the running total, in two panels with one shared x axis; it never has two y axes.
- `scatter`: one point per row (`x`, `y`), with optional `color` and `size`. Each group changes shape and color, with a legend.
- `radar`: from 3 to 8 axes (the categories). Each series is a polygon with different dashes. Negative values are drawn as 0. With fewer than 3 or more than 8 axes it warns.
- `funnel`: one step per category; it uses only the first series and shows the value, the percentage of the start and what is lost or added. Negative values are drawn as 0.
- `heatmap`: a matrix of cells `x` by `y`; with `data` it requires `x` and `y` (`by` and `split` also work) and a value. If several rows fall in the same cell, `sum` adds them, `avg` and `color` average them and `count` counts them; `max` sets the color cap. Empty cells stay as gaps. It has a color legend.
- With `format 3`, a pie or donut has at most 6 slices counting "Other": if there are more categories, the 5 largest stay and the rest is grouped into "Other". Percentages are distributed with the largest remainder method and add up to 100; the donut writes the total in the hole.
- Lines and areas need an ordered axis (number or date); if the categories are names, it warns and they are drawn anyway.
- A chart as a free shape goes in any diagram type and follows the live rows of the dataset during the scene: `shape sales chart "Sales" [chart: stacked, data: orders, by: product, sum: total, split: status, width: 420, height: 260] @ 400,0`. It needs `chart` and `data`; `width` and `height` are the size of the box; the text is the title. JSON: `{ "id": "sales", "kind": "chart", "chart": "stacked", "text": "Sales", "data": { "from": "orders", "by": "product", "sum": "total", "split": "status" }, "width": 420, "height": 260, "x": 400, "y": 0 }`.
- The still image of a chart with data shows the data of the start; a chart as a free shape, its initial state.

```
chart combo format 3
dataset orders "Orders"
  columns id number, product text, hour number, total number, status text
  row 1001, Sneakers, 9, 45990, paid
  row 1002, T-shirt, 9, 12990, paid
  row 1003, Backpack, 10, 29990, rejected
data orders [by: hour, sum: total, sort: name]
```

```
chart heatmap format 3
dataset day "One day"
  columns service text, hour number, latency number
  row store, 14, 523
  row api, 14, 665
  row payments, 14, 612
  row orders, 14, 65
data day [x: hour, y: service, color: latency, max: 900]
```

```
architecture down format 3
dataset orders "Orders"
  columns id number, product text, status text, total number
  row 1001, Sneakers, paid, 45990
  row 1002, T-shirt, paid, 12990
  row 1003, Backpack, rejected, 29990

api "API" [tech: nestjs]
db "Orders" [tech: postgres]
api -> db

shape sales chart "Sales" [chart: stacked, data: orders, by: product, sum: total, split: status, width: 420, height: 260] @ 0,90
```

```json
{
  "type": "chart", "format": 3, "title": "Sales by hour", "kind": "combo", "unit": "M CLP",
  "datasets": { "orders": { "columns": [ { "name": "hour", "type": "number" }, { "name": "total", "type": "number" } ], "rows": [ [9, 58980], [10, 45990] ] } },
  "data": { "from": "orders", "by": "hour", "sum": "total", "sort": "name" }
}
```

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "orders": { "columns": [ { "name": "id", "type": "number" }, { "name": "product", "type": "text" }, { "name": "total", "type": "number" }, { "name": "status", "type": "text" } ], "rows": [ [1001, "Sneakers", 45990, "paid"], [1003, "Backpack", 29990, "rejected"] ] } },
  "nodes": [ { "id": "api", "title": "API" } ],
  "edges": [],
  "shapes": [ { "id": "sales", "kind": "chart", "chart": "stacked", "text": "Sales", "data": { "from": "orders", "by": "product", "sum": "total", "split": "status" }, "width": 420, "height": 260, "x": 0, "y": 90 } ]
}
```

### Heat map (`heat`)

```
architecture right format 3
dataset day "One day"
  columns service text, hour number, latency number
  row api, 14, 665
  row payments, 14, 612
  row orders, 14, 65

api "API"
payments "Payments"
orders "Orders"
api -> payments
api -> orders

heat latency [data: day, on: service, time: hour, max: 900]
```

- `heat metric [data: dataset, on: column, time: other, max: N]` paints the boxes of `architecture` and `flow` with the value of a column of the dataset, with the number written and a color legend. `on` says which column holds the id of each box; `metric` is the column that is measured. `max` sets the top of the scale.
- With `time`, the player has a slider of moments; the still image shows the last moment. Without `time`, it uses all the rows (if there are several with the same id, it averages them).
- JSON: `heat: { metric, data, on, time?, max? }`. There is only one `heat` per diagram.

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "day": { "title": "One day", "columns": [ { "name": "service", "type": "text" }, { "name": "hour", "type": "number" }, { "name": "latency", "type": "number" } ], "rows": [ ["api", 14, 665], ["payments", 14, 612] ] } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "payments", "title": "Payments" } ],
  "edges": [ { "from": "api", "to": "payments" } ],
  "heat": { "metric": "latency", "data": "day", "on": "service", "time": "hour", "max": 900 }
}
```

### `sankey`: flow of quantities

```
sankey right format 3
unit "$"
web "Web"
paid "Paid" [color: green]
web -> paid : 120
```

- Nodes `id "Title" [color]` and connections `source -> target : value` with a number greater than 0; a cycle is an error. Write them by hand or read them from a `dataset` with `data orders [steps: [city, payment, status], sum: total, color: status]`: `steps` are the columns of each level, `sum`/`avg`/`count` the measure and `color` a column that groups the bands. Do not mix written connections with `data`.
- Limits: 60 nodes and 200 connections. The still image shows the complete Sankey.
- JSON: `type: "sankey"`, `unit?`, `nodes: [{ id, title?, color? }]`, `links: [{ from, to, value }]` or `data`. The direction goes in `direction`.

```json
{
  "type": "sankey", "format": 3, "title": "Where the orders go", "unit": "$",
  "nodes": [ { "id": "web", "title": "Website" }, { "id": "paid", "title": "Paid", "color": "green" } ],
  "links": [ { "from": "web", "to": "paid", "value": 120 } ]
}
```

```
sankey right format 3
title "Orders by stage"
dataset orders "Orders"
  columns id number, city text, payment text, status text, total number
  row 1001, Santiago, Card, paid, 45990
  row 1002, Temuco, Transfer, rejected, 12990
data orders [steps: [city, payment, status], sum: total, color: status]
```

### `topic`: topics, partitions and groups

```
topic orders "Orders" format 3
partitions 3 [key: customer]
event Ana "created" [partition: 0, offset: 0]
event Beto "created" [partition: 1, offset: 0]
event Ana "paid" [partition: 0, offset: 1]
group email "Email" [pace: 1500ms, stop: 2300ms, back: 7300ms, committed: [2, 1, 0]]
```

- `topic id "Title" format 3`; `partitions N [key: column]`; events `event key "label" [partition: N, offset: M]`, with optional key, partition and offset; groups `group id "Title" [pace, stop, back, committed]`, with times in milliseconds (`ms` or `s`) and a list of committed offsets per partition. The committed offset is the next one that will be read.
- Facts: without `partition`, the partition is `(murmur2(key) & 0x7fffffff) % partitions`. Events without a key stay in the same partition per batch. Offsets grow per partition. The lag is the end offset minus the committed one. Reading does not delete; order is kept only within each partition.
- Limits: 12 partitions, 200 events and 6 groups. The still image shows the complete topic.
- JSON: `type: "topic"`, `id`, `title?`, `partitions`, `keyName?`, `events: [{ key?, label, partition?, offset? }]`, `groups: [{ id, title?, paceMs?, stopMs?, backMs?, committed? }]`.

```json
{
  "type": "topic", "format": 3, "id": "orders", "title": "Orders", "partitions": 3, "keyName": "customer",
  "events": [ { "key": "Ana", "label": "created", "partition": 0, "offset": 0 }, { "key": "Beto", "label": "created", "partition": 1, "offset": 0 } ],
  "groups": [ { "id": "email", "title": "Email", "paceMs": 1500, "stopMs": 2300, "backMs": 7300, "committed": [1, 1, 0] } ]
}
```

### Limits of `format 3`

Going over one is an error on its line or a warning, never a silent cut. The `format 2` limits of **Limits** in 7c still apply.

| Thing | Maximum |
|---|---|
| `dataset` | 20 per file; 30 columns and 500 rows in each one |
| `body` | 100 per file, of 64 KB each |
| Fields of a `packet` | 12, with no repeated names |
| `endpoint` per box | 12 |
| `scenario` | 20 per diagram |
| Visible rows of a live table | from 1 to 20 |
| Slices of a pie or donut | 6 counting "Other" |
| `sankey` | 60 nodes and 200 connections |
| `topic` | 12 partitions, 200 events and 6 groups |
| Calls of a `trace` | 200 calls, 20 levels |
| `latency` and `limit` of a `trace` | from 0 (limit from 1 ms) to 3 600 000 ms |
| `burst` of an animation | from 4 to 40 sparks |
| `scaleX` and `scaleY` | from -4 to 4 |
| `steps` of a query | from 2 to 30 |
| `top` of a query | from 1 to 500 |
| `zoom` of `camera` | from 1 to 4 |

### The still image

- The data of a chart, a live table or a gauge: that of the start.
- `heat`: the last moment.
- `trace`: complete, with its bars.
- `scenario` and `on tap`: nothing; they do not change the drawing.
- `sankey`, `topic`, endpoints, latencies, bodies and packet fields: the complete drawing, without actions.
- `count`, `write` and `camera`: the initial state; the number and the text from before the change, and the complete diagram.

### Privacy

- A packet field with `[private]` is drawn as `•••` and its value is never written in the SVG or in the HTML.
- In the body viewer, the names `correo`, `mail`, `token`, `clave`, `password`, `contraseña`, `tarjeta`, `secret`, `rut`, `pass` and `cvv` (as a whole word, in any case and ignoring accents) cover their whole value: also objects and lists, XML attributes and elements with attributes, YAML nested by indentation, CSV columns, form fields and multipart parts. A button shows it.
- The file always keeps what the person wrote; what is hidden is what is shown.

## 7e. Reuse and share (format 4)

It needs `format 4` in the header (`architecture right format 4`), which includes all of `format 3`. A file without it is drawn the same as always. The editor and the commands raise the number by themselves, with a notice.

```
architecture right format 4
value company "Acme"
value version "2.1"
title "Payments of {{company}}"
color brand "#b3541e"
style .base [radius: 10, stroke: brand]
style .critical [class: base, weight: 3]
template service [tech: nestjs, class: critical, status: prop]
transition drop 500ms
  at 0% [y: -60, opacity: 0, blur: 6]
motion notice 900ms [burst: 12, burstColor: brand, burstFigure: star, ripple: 2, shine]
  at 0% [scale: 1, glow: 0]
  at 50% [scale: 1.05, glow: 18]
effect alarm target
  play notice on target [times: 2]
    set target [stroke: red, over: 300ms]

web "Web"
api "API {{version}}" [as: service]
db "Database" [tech: postgres]
web -> api -> db : reads

animate scene
  step : "The API fails"
    show api [with: drop]
      run alarm on api [delay: 200ms]
```

| Line | What it is | Where it is used |
|---|---|---|
| `a -> b -> c : text` | one connection per arrow, all with the same text and the same fields. It is only a way of writing: in JSON they are separate connections and `toOak` joins them | in place of a connection |
| `value name "text"` | a constant | `{{name}}` in titles and in the labels of boxes, zones, connections, messages and steps. Not in ids, bodies, icons or names. A constant does not name another, and a `{{…}}` without a constant stays as text |
| `template name [fields]` | the fields of a box, except `id`, `x`, `y` and `locked` | `[as: name]` on a box; also on a participant of `sequence` |
| `style .name [class: other]` | a style that starts from another, up to 4 one on top of another and never in a circle | like any style |
| `transition name 500ms` | the points of an entrance; in reverse it is the exit. What a point does not say at 100 % is the piece itself | `[with: name]` on `show` and `hide` |
| `transition pages name` | how a page enters when you change to it: `fade`, `slide`, `zoom` or a transition of the file | at the root of a pages document; seen in the viewer and in shared links |
| `effect name target` | actions on `target`. An effect does not run another | `run name on piece`, which only takes `delay` and what goes below |

Who wins on a box, from weakest to strongest: the general styles, what the template says with its styles, the `class` styles of the box and what is written on the box.

### Light and blur

The points of a `motion` and the `set` action take `blur` (0 to 12) and `glow` (0 to 24, with the border color). A `motion` takes `ripple` (from 1 to 5 rings that come out of the piece), `shine` (a band of light that crosses it) and, for its sparks, `burst` (from 4 to 40), `burstColor` (a color) and `burstFigure` (`drop`, `circle`, `square`, `star` or `heart`). At most 20 pieces blur or glow at the same time.

### Style packages (`package`)

A package gathers what you want to use in several files, with an owner, a name and a version. The file carries the whole copy: it is drawn the same without a connection and does not change by itself.

```
architecture right format 4
package acme/brand 1 [title: "Acme brand", author: "Acme", license: MIT]
  palette teal "#0b4f59" "#7fd1de"
  color ink "#1e3a5f"
  style .critical [stroke: ink, weight: 3]
  template service [class: critical]
  value company "Acme"
api "API of {{company}}" [as: service]
db "Database" [class: brand.critical]
api -> db
```

- A package holds `palette`, `color`, `style`, `motion`, `packet`, `icon`, `value`, `template`, `transition` and `effect`. `palette name "#light" "#dark"` gives a palette color one tone for the light page and another for the dark one.
- What it brings is used by its name or, if two have it, with the package name in front: `brand.critical` is from `acme/brand`. What is in the file wins over what is in a package, and a package wins over those before it.
- A file holds up to 5 packages, which together weigh up to 256 KB. A `.oakpack` file is a single package, written the same way.
- `hash` is the fingerprint of the content. If someone changes the copy by hand, Oak warns about it, and updating the package overwrites that change.
- In the editor they are under **Styles → Packages**, and those that others publish are under **Community**.

A pages document writes all this at the root, for all pages, or in one page, for that page.

### Elements: boxes with parts and ports (`format 6`)

With `format 6`, a `template` says what is inside its boxes and where. It works in `architecture`, `flow`, `state` and `class`.

```
architecture right format 6

template service [w: 210, h: 92, radius: 14]
  part icon [kind: icon, x: 12, y: 11, size: 18, icon: server]
  part title [x: 52, y: 12]
  part sub [x: 52, y: 31, size: 11]
  part version [at: top-right, x: 12, y: 14, size: 10, sample: "v1"]
  part rule [kind: line, at: bottom, x: 12, y: 32]
  part team [at: bottom-left, x: 13, y: 8, size: 11]
  part health [kind: status, at: bottom-right, x: 13, y: 12]
  port http [side: left]
  port sql [side: right]

payments "Payments" [as: service, stereotype: "NestJS", parts: { version: "v2.1", team: "Billing", health: warn }]
db "Database" [tech: postgres]
payments.sql -> db
```

| Line | What it is |
|---|---|
| `part name [kind: text]` | something inside the box. `kind`: `text` (if not given), `icon`, `figure` (`rect`, `pill`, `circle`), `line` (`vertical: true` puts it from top to bottom) or `status` (`ok`, `warn`, `error`, `off`) |
| `port name [side: right, along: 0.5]` | a point on the edge where a connection ends: `box.port`. Without `along`, the ports of one side share it |

- `part title` writes the name of the box, `part sub` its second line and `part icon` draws its icon.
- `at` is one of nine places (`top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`); `x` and `y` go inward from there. The part keeps its place if the box grows.
- `group: header` on several parts makes them move as one in the editor. It does not change the drawing.
- The box fills the parts with `parts: { name: "value" }`. `label` is the text of a box that does not say one; `sample` shows only while designing the element.
- Up to 24 parts and 16 ports. An element does not hold another one inside, but it can be based on another with `as`.
- A port that does not exist takes the connection to the box, and a warning says so.

## 8. Pages

Every document can have several pages. One with a single page is written as its diagram; with two or more, the file holds one diagram per page (the editor shows them in the page list; `render` writes one SVG/PNG per page, one HTML with tabs and one multi-page PDF).

- First line: `pages "Title"` (the title is optional).
- Each page: `page id "Name"` and **its diagram indented below** (type line, directives and body, the same as a normal `.oak`, with 2 more spaces).
- Or else the diagram in another file, relative to the pages file: `page id "Name" [file: "flow.oak"]` (`.json`, `.oak`, `.mmd`, `.d2`, `.dsl` work). A page takes one or the other, not both.
- **Shared styles:** `format` goes on the `pages` line, and never inside a page. The `color`, `style`, `motion`, `packet` and `icon` lines not indented, before the first `page`, apply to all the pages written in the file. With `format: 3`, `dataset` and `body` also go before the first `page` and apply to all inline pages. A page can add its own: with the same name, the one of the page replaces the shared one entirely, and the styles of the page go after the shared ones. A page with `[file: …]` uses only those of its own file.

```
pages "Pricing platform"

page context "Context"
  architecture right
  user "Customer app" [tech: mobile]
  api "Core API" [tech: gcp.cloudrun]
  user -> api : HTTPS 443

page ingestion "Ingestion" [file: "flow.json"]

page progress "Progress"
  chart bar
  categories Core, Ingestion
  series Done 80, 55
  shape goal text "Goal: 70 %" [color: green, fill] @ 40,8
```

```
pages "Purchase" [format: 2]

color brand "#c33c00"
style .critical [stroke: brand, weight: 2.5]

page context "Context"
  architecture right
  api "API" [class: critical]
  db "Orders"
  api -> db

page flow "Flow"
  flow right
  style .critical [fill: brand]
  pay "Pay" [class: critical]
  notify "Notify"
  pay -> notify
```

## 9. Canonical form and round-trip laws

`toOak` always writes the same text for the same data:

1. Type line (with the chart `kind`, `direction` and `format`), `Base` directives in order (`title`, `kicker`, `lead`, `aspect`, `iconColor`, `legend`), type directives, `set` for fields without their own syntax; a blank line. Then the `color` lines, by name, the `style` lines, by their order, and the `motion`, `packet` and `icon` lines and, with `format 3`, the `body` and `dataset` lines, by name. A saved `order` that is not that of its line is written as an attribute: `style .x [order: 5, …]`.
2. Declarations in JSON order, nested with 2 spaces; declaration labels in quotes; attributes in schema order, flags for booleans set to `true`, and unknown fields at the end.
3. Connections / relations / transitions, one per line; then the shapes (`shape`), the comments (`comment`) and at the end the `positions` block if loose positions remain. With `format 3`, `scenario`, `on tap`, `trace` and `heat` come after.
4. In a pages document: `pages "Title"` (with `[format: 2]` if it has it), its shared definitions, a blank line and each `page` with its canonical diagram indented 2 spaces.

Laws, tested with all the examples and with cases that cover each field of each type:

- `parseOak(toOak(x)).data` equals `x` (including explicit default values, explicit empty lists and unknown fields).
- `toOak(parseOak(t).data)` is a fixed point: applying it again gives the same text.

The canonical text does not keep comments or free form (aliases such as `-->` in flow, `switch`, `-` bullets, reversed arrows in class): they are normalized.
