<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-oscuro.svg">
    <img src="docs/logo.svg" width="260" alt="Oak">
  </picture>
</p>

<p align="center">
  <b>Diagrams from JSON, text or Mermaid, drawn by you, your terminal or your agent.</b><br>
  Thirteen diagram types, with the look you choose: ready styles and effects, your own, or a package of the community.<br>
  The command and the packages are called <code>open-arch-kit</code>.
</p>

<p align="center">
  <a href="https://editor.openarchkit.dev"><b>Open the editor</b></a> &nbsp;·&nbsp;
  <a href="https://openarchkit.dev/docs/">Guide</a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#styles-effects-and-packages">Styles</a> &nbsp;·&nbsp;
  <a href="#the-community">Community</a> &nbsp;·&nbsp;
  <a href="#thirteen-diagram-types">Gallery</a> &nbsp;·&nbsp;
  <a href="#connect-your-agent">MCP setup</a> &nbsp;·&nbsp;
  <a href="https://openarchkit.dev">Website</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/diagram%20types-13-013f48" alt="13 diagram types">
  <img src="https://img.shields.io/badge/node-22%2B-3c873a" alt="Node 22+">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6" alt="TypeScript strict">
  <img src="https://img.shields.io/badge/tests-vitest-6e9f18" alt="Tested with Vitest">
  <a href="https://www.npmjs.com/package/open-arch-kit"><img src="https://img.shields.io/npm/v/open-arch-kit?color=c33c00" alt="Version on npm"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/licence-PolyForm%20Shield%201.0.0-6b4e3d" alt="Licence: PolyForm Shield 1.0.0"></a>
</p>

<p align="center">
  <img src="docs/examples/panel.png" width="900" alt="The editor: the .oak text of an entity–relationship diagram beside its drawing on the canvas">
</p>

## Why open-arch-kit

### 1. Write what it is, not where it goes

You list the boxes and the arrows. open-arch-kit places them with ELK, draws orthogonal routes
with rounded corners, keeps labels off the lines and adds the legend. A spec is plain JSON
checked by a schema, or a few lines of `.oak` text:

```
architecture right

user "Store app" [tech: mobile]
zone gcp "GCP · private VPC" [kind: gcp]
  api "Core API" [tech: gcp.cloudrun, lines: ["NestJS", "min ≥ 1"], status: exist]
  db [tech: gcp.cloudsql, box3d]

user -> api : HTTPS 443
api -> db : SQL [kind: sync]
```

`"tech"` gives a box its official icon and a subtitle. There are more than 190 to pick from:
GCP, AWS, Azure, databases, queues and frameworks. The [guide](https://openarchkit.dev/docs/language/) explains the
language with examples that you can open and change.

### 2. Text and canvas edit the same file

`node dist/cli.js live examples` opens a panel on a folder. Drag a box and its arrows follow
while you drag. Edit the text and the drawing updates. Both write back to the same `.json` or `.oak`
file, so the diagram lives in git next to the code. When the file changes on disk, the panel reloads.

### 3. Your agent draws, then looks at its own work

The MCP server gives Claude Code, or any MCP client, the same engine. The agent writes a spec,
renders it and gets the PNG back to check it before you see it. Point it at a folder with
`live_preview` and you watch each change land in the panel. [Connect your agent ↓](#connect-your-agent)

### 4. Your code draws its own map

`discover` reads a repository and draws its packages, modules and the services they use. Every
arrow keeps the `file:line` that proves it. Commit the map, and `drift` tells you when the code
has moved on. [Map your code ↓](#map-your-code-catch-drift)

### 5. The look is yours

Oak has a default look, so a diagram is tidy from the first line. From there you change what you want: colours, borders,
fonts, shadows, animations and effects. Take a ready package from the [community](#the-community), or make the one of your
company and share it. [See the styles ↓](#styles-effects-and-packages)

### 6. It moves and carries data

A drawing can play a scene step by step, and its tables, charts and counters change with it, like
this one ([`live-order.oak`](https://github.com/CTroncoso11/oak-format/blob/main/gallery/live-order.oak)):

<p align="center">
  <img src="https://raw.githubusercontent.com/CTroncoso11/oak-format/main/gallery/live-order.svg" width="900" alt="An order enters the API and is saved, and the table, two charts and a counter change">
</p>

## Styles, effects and packages

These six pictures are the same diagram. Only the package changes, and the names of its styles on two of the boxes.
Click one to see its text:

<table>
  <tr>
    <td width="33%"><a href="examples/look-default.oak"><img src="docs/examples/look-default.png" alt="The same four boxes with the Oak look"></a><br><b>Oak</b> · what you get if you say nothing</td>
    <td width="33%"><a href="examples/look-blueprint.oak"><img src="docs/examples/look-blueprint.png" alt="The same four boxes with the Blueprint look"></a><br><b>Blueprint</b> · <code>oak/blueprint</code></td>
    <td width="33%"><a href="examples/look-candy.oak"><img src="docs/examples/look-candy.png" alt="The same four boxes with the Candy look"></a><br><b>Candy</b> · <code>oak/candy</code></td>
  </tr>
  <tr>
    <td width="33%"><a href="examples/look-midnight.oak"><img src="docs/examples/look-midnight.png" alt="The same four boxes with the Midnight look"></a><br><b>Midnight</b> · <code>oak/midnight</code></td>
    <td width="33%"><a href="examples/look-forest.oak"><img src="docs/examples/look-forest.png" alt="The same four boxes with the Forest look"></a><br><b>Forest</b> · <code>oak/forest</code></td>
    <td width="33%"><a href="examples/look-terra.oak"><img src="docs/examples/look-terra.png" alt="The same four boxes with the Terra look"></a><br><b>Terra</b> · <code>oak/terra</code></td>
  </tr>
</table>

### Change the look in seconds

In the editor, open the **Library**. It has the styles, colours, animations, transitions, effects, constants, templates and
packages of the file. Change a style once and every box and arrow that uses it changes. Select a piece to change its
colour, border, corners, shadow, font or arrow heads by hand.

<p align="center">
  <img src="docs/examples/library.png" width="900" alt="The editor with the Library open on Packages: the Midnight look is in the file and dresses the whole diagram">
</p>

In the text it is the same: put the block of a package below the first line and use its names. The file keeps its own copy,
so it draws the same without a network, and nobody can change your diagram from outside.

```
architecture down format 4

package acme/brand 1 [title: "Acme", license: "MIT"]
  color brand "#c65a1e"
  style node [stroke: brand, radius: 14, shadow: soft]
  style .critical [fill: "#fff1e8", weight: 3]
  template service [tech: nestjs, class: critical]

orders "Orders" [as: service]
payments "Payments" [as: service, tech: go]

orders -> payments
```

### Effects and transitions

A piece can shake, glow, throw sparks or come in from a side. Use the ready ones, or draw your own point by point in the
editor. This scene uses five packages of effects and transitions ([`effects.oak`](examples/effects.oak)):

<p align="center">
  <img src="docs/examples/effects.svg" width="900" alt="Each box comes in with its own transition, the stock raises an alarm with red stars and the bank celebrates">
</p>

### The community

The [community](https://editor.openarchkit.dev/#/p) is the window where people share their packages of styles, effects,
transitions, templates and icons. It starts with 24 packages made by Oak, free to use (CC0). You need no account to look,
try or download; likes, favourites and publishing need a Google account.

<p align="center">
  <a href="https://editor.openarchkit.dev/#/p"><img src="docs/examples/community.png" width="900" alt="The community: cards with a drawn preview of each package, a search box and filters by kind"></a>
</p>

| You can | How |
|---|---|
| **Find** a package | search, filter by kind, and sort by most liked, newest or most used |
| **Try** it on your open diagram | nothing is saved, and one click takes you back |
| **Use** it in a diagram | one click; later the editor tells you of a new version and shows what changes before you update |
| **Keep** it | give a like, or save it in your favourites, which are also in the Library |
| **Share** it | copy the link of the package, or download it as a `.oakpack` file |
| **Publish** yours | choose what goes in, the licence, and who sees it: only you, your team, people with the link or everybody |
| **Make your version** of another one | when its licence allows it; the credit to the first author stays |

A company can keep its brand in one package for its team, and every diagram has the same look. The editor on your own
computer also opens and saves `.oakpack` files. More in the guide: [Looks to copy](https://openarchkit.dev/docs/looks/),
[Packages](https://openarchkit.dev/docs/packages/), [Effects](https://openarchkit.dev/docs/effects/) and
[Transitions](https://openarchkit.dev/docs/transitions/).

## Thirteen diagram types

These pictures have the default look; any package can change it. Each one comes from a file in [`oak-format/engine/examples/`](https://github.com/CTroncoso11/oak-format/tree/main/engine/examples). Click a picture to see its source.

<table>
  <tr>
    <td width="50%"><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/flow.json"><img src="docs/examples/flow.png" alt="Activity flow with swimlanes"></a><br><b>Flow</b> · UML activity: lanes, guards, proposed steps</td>
    <td width="50%"><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/sequence.json"><img src="docs/examples/sequence.png" alt="Sequence diagram"></a><br><b>Sequence</b> · alt / loop / opt, activations, numbering</td>
  </tr>
  <tr>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/aws.json"><img src="docs/examples/aws.png" alt="AWS architecture with official icons"></a><br><b>Architecture</b> · C4 and deployment, nested zones, cloud icons</td>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/er.json"><img src="docs/examples/er.png" alt="Entity–relationship diagram"></a><br><b>Entity–relationship</b> · PK / FK / UK, foreign-key columns, crow's foot, self relations</td>
  </tr>
  <tr>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/class.json"><img src="docs/examples/class.png" alt="UML class diagram"></a><br><b>Class</b> · stereotypes, visibility, packages, every UML relation</td>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/state.json"><img src="docs/examples/state.png" alt="UML state machine"></a><br><b>State</b> · composite states, history, fork / join, entry / do / exit</td>
  </tr>
  <tr>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/mindmap.json"><img src="docs/examples/mindmap.png" alt="Mind map"></a><br><b>Mind map</b> · branches on both sides, icons, status</td>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/gitgraph.json"><img src="docs/examples/gitgraph.png" alt="Git branch graph"></a><br><b>Git graph</b> · branches, merges, cherry-picks, tags</td>
  </tr>
  <tr>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/chart.json"><img src="docs/examples/chart.png" alt="Bar and line chart"></a><br><b>Chart</b> · bar, stacked, line, area, pie, donut; projected series</td>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/wireframe.json"><img src="docs/examples/wireframe.png" alt="Phone, tablet and desktop wireframes"></a><br><b>Wireframe</b> · 40 controls on phone, tablet or desktop, numbered notes</td>
  </tr>
  <tr>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/gantt.json"><img src="docs/examples/gantt.png" alt="Gantt plan"></a><br><b>Gantt</b> · sections, dependencies, milestones, working days and holidays, colors per track, summary bars, deadline lines, critical path, lags, collapsible sections, baselines with slip and a workload lane</td>
    <td><a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/arch.json"><img src="docs/examples/arch.png" alt="Google Cloud deployment with network zones"></a><br><b>Architecture, as a deployment</b> · nested zones, protocols and ports on every arrow, both directions</td>
  </tr>
  <tr>
    <td><a href="examples/sankey.oak"><img src="docs/examples/sankey.png" alt="Orders that go from the web and the app to paid and refused"></a><br><b>Sankey</b> · amounts that split and join, from one stage to the next</td>
    <td><a href="examples/topic.oak"><img src="docs/examples/topic.png" alt="Events in the partitions of a queue and two groups that read them"></a><br><b>Topic</b> · an event queue: partitions, keys and how far each group has read</td>
  </tr>
</table>

Draw free shapes, notes and arrows over any diagram, and they go out with it
([`shapes.json`](https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/shapes.json)):

<p align="center">
  <img src="docs/examples/shapes.png" width="900" alt="A flow diagram with an amber box around a decision, a note, a red arrow and a blue box drawn over it">
</p>

Give elements a shadow or a turn, let each arrow move at its own pace, and play the steps in order with a text for each
one ([`order-in-motion.oak`](https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/order-in-motion.oak)):

<p align="center">
  <img src="docs/examples/order-in-motion.png" width="900" alt="An order from the shop to the courier: four kinds of shadow, a turned card and a turned label">
</p>

Give a colour or a look a name once and use it in many boxes, arrows and shapes. Change it in one line and all of them
change ([`styles.oak`](https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/styles.oak)):

```
architecture right format 2

color brand "#c33c00"
style node [shadow: soft]
style .critical [fill: "#fff1e8", stroke: brand, weight: 2.4]
style .money [color: brand, weight: 4, motion: dot]

shop "Shop"
checkout "Checkout" [class: critical]
payments "Payments" [class: critical]

shop -> checkout : pays [class: money]
checkout -> payments : charge [class: money]
```

<p align="center">
  <img src="docs/examples/styles.png" width="900" alt="A shop: the critical boxes share an orange border, the money arrows are wide, the partners have a dashed border and the old reports are faded">
</p>

Make your own animations, send packets through the arrows and say what happens when they arrive. An indented action
starts when the one above it ends:

```
architecture right format 2

motion beat 600ms
  at 0% [scale: 1]
  at 50% [scale: 1.1, ease: out]
  at 100% [scale: 1]
packet order "Order" [color: "#c33c00", shape: pill, trail]

shop "Shop"
api "API"
db "Orders"

shop -> api
api -> db

animate scene loop
  step : "An order goes out"
    send order shop -> api [over: 1s]
      play beat on api
      send order api -> db
        set db [fill: "#e4f3e9", stroke: green]
```

Boxes can also come and go (`show`, `hide`), and every colour, border, shadow and arrow head can change. The editor, the
animated SVG, the HTML page and the GIF, WebP, WebM and MP4 files play the same scene. These pictures are moving; click
one to see its text:

<table>
  <tr>
    <td width="33%"><a href="https://github.com/CTroncoso11/oak-format/blob/main/gallery/parcel.oak"><img src="https://raw.githubusercontent.com/CTroncoso11/oak-format/main/gallery/parcel.svg" alt="An order is paid and prepared, and three boxes travel by truck to a home"></a><br><b>Shop order</b> · packets with their own icons and colours</td>
    <td width="33%"><a href="https://github.com/CTroncoso11/oak-format/blob/main/gallery/black-friday.oak"><img src="https://raw.githubusercontent.com/CTroncoso11/oak-format/main/gallery/black-friday.svg" alt="The visits of a shop go up, its database gives out and the traffic moves to the replica"></a><br><b>Incident</b> · meters, an alarm and a switch to the replica</td>
    <td width="33%"><a href="https://github.com/CTroncoso11/oak-format/blob/main/gallery/deploy.oak"><img src="https://raw.githubusercontent.com/CTroncoso11/oak-format/main/gallery/deploy.svg" alt="Version 2 appears beside version 1, takes its traffic, and version 1 disappears"></a><br><b>Release</b> · boxes and lines that come and go</td>
  </tr>
</table>

Write a part once and use it again: `template` makes boxes and arrows with holes to fill, `value` keeps a text or a number
in one place, `effect` names a piece of a scene, and a package brings the styles, colours and effects of a team to every
file ([`format4-incident-response.oak`](https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/format4-incident-response.oak)):

<p align="center">
  <img src="docs/examples/incident-response.png" width="900" alt="An incident drawn with values, templates and an effect: the monitor, the person on call and the traffic that moves to the replica">
</p>

The first line says which format a file needs. A file without `format` reads and draws as always:

| Line | Turns on | Guide |
|---|---|---|
| `format 2` | named styles and colours, own animations, packets, scenes | [Styles](https://openarchkit.dev/docs/styles/), [Scenes](https://openarchkit.dev/docs/scenes/) |
| `format 3` | live data, meters, message bodies, scenarios, `sankey` and `topic` | [Data](https://openarchkit.dev/docs/data/), [Touch and scenarios](https://openarchkit.dev/docs/interaction/) |
| `format 4` | values, templates, effects and packages | [Format 4](https://openarchkit.dev/docs/format4/), [Packages](https://openarchkit.dev/docs/packages/) |
| `format 5` | the look of every piece in all 13 types, the zones and the page background | [`docs/DSL.md`](docs/DSL.md) |

**The whole guide is in [openarchkit.dev/docs](https://openarchkit.dev/docs/)**, in English and Spanish. The references that
the agents read are in this repository, in Spanish: [docs/GUIDE.md](docs/GUIDE.md) has every field of every type, and
[docs/DSL.md](docs/DSL.md) the full grammar of `.oak`.

## Oak and its parts

| Part | What it is |
|---|---|
| [editor.openarchkit.dev](https://editor.openarchkit.dev) | the editor online: draw, share a link and work together, with nothing to install |
| [Community](https://editor.openarchkit.dev/#/p) | packages of styles, effects, transitions, templates and icons, to use and to share |
| [open-arch-kit](https://www.npmjs.com/package/open-arch-kit) | this repository, on npm: the editor, the command line and the MCP server on your computer |
| [oak-format](https://github.com/CTroncoso11/oak-format) | the engine that reads `.oak` and draws it, to use in your own page or program. Open source, Apache 2.0 |
| [Oak Diagrams](https://github.com/CTroncoso11/oak-obsidian) | the plugin that draws `.oak` in the notes of Obsidian |

## Quick start

You need Node 22+, and Chrome or Edge for PNG and PDF (or set `CHROME_PATH`).

```bash
git clone https://github.com/CTroncoso11/open-arch-kit.git
cd open-arch-kit
npm ci && npm ci --prefix web && npm run build
node dist/cli.js live examples          # panel on http://127.0.0.1:4800
```

To try it without cloning: `npx open-arch-kit@latest live .` opens the panel on the folder where you are.

### Connect your agent

One command finds Claude Code, Codex and Cursor on your computer and connects them. You need Node 22 or newer.

```bash
npx -y open-arch-kit@latest connect                               # your diagrams of the online editor
npx -y open-arch-kit@latest connect --to http://127.0.0.1:4900    # an editor on your computer (serve)
npx -y open-arch-kit@latest connect --local                       # only the files of your computer
```

The first one opens the browser: check the code and press **Authorize**. Each command takes the place of the one before.
For another MCP client, add `--print` and paste the settings it shows.

The server gives the agent few tools, because each one costs tokens in every request. For an agent that works better
with one tool for each command of the editor, set `OAK_TOOLS=all` in the environment of the MCP server.

To use your own build of this repository, register `node /path/to/open-arch-kit/dist/mcp.js`
as the MCP server, and restart the agent after each `npm run build`.
`npm run package` builds the npm package in `out/npm`.

The engine that reads `.oak` and draws it lives in the
[oak-format](https://github.com/CTroncoso11/oak-format) repository. To change it, run this from an
oak-format checkout:

```bash
npm run engine:watch -- ../open-arch-kit
```

It builds the engine into this repository's `node_modules/oak-format/lib`. Vite picks up the new
files; a Node server needs a restart.

## Working with agents

| It can | With |
|---|---|
| **Learn the format** (JSON specs or `.oak` text): first what every diagram needs, then only the chapter of the one it draws | `guide` |
| **Find icons and technologies**, also by concept in Spanish or English (*"cola de mensajes"*, *"pago"*) | `list_icons`, `list_tech`, `find_icons_for` |
| **Start from a template** (14 ready diagrams: approval flow, 3-tier web, C4 context, OAuth login, data model…) | `list_starter_templates`, `get_starter_template` |
| **Check a spec** before it draws: all the errors at once, with the line and how to mend each | `validate` |
| **Draw and see** the result as a PNG | `render_diagram` |
| **Convert** Mermaid, D2, Structurizr, Excalidraw, `.oak` or JSON | `convert` |
| **Work on files without the panel**: create, open, save (validated, atomic, with images next to it) | `diagram_create`, `diagram_open`, `diagram_save` |
| **Map a repository** and check the map against the code | `discover_architecture`, `drift_report` |
| **Turn a live database** into an ER diagram (metadata only; password stays in an env var) | `discover_database` |
| **Check the finished drawing** and fix what it can (files) | `diagram_lint`, `diagram_autofix` |
| **Show you** each edit as it happens ¹ | `live_preview` |
| **See your canvas** ¹: the open file and what you selected | `canvas_state`, `canvas_screenshot` |
| **Edit** with small, checked steps: any command of the editor, several in one call | `canvas_edit` |
| **List the commands** and the arguments of each | `command_help` |
| **Frame the view** ¹ on the whole drawing or on some elements | `fit_view` |
| **Explain an element**: its connections, group, comments, code references and which style gives each value of its look | `explain_element` |
| **Read the comment threads** of the canvas; the commands `start_thread`, `reply_comment` and `resolve_thread` open, answer and close them | `list_comments` ¹ |

¹ Only when the diagrams are files of your computer.

With an online editor (`connect`, or `OAK_SERVER_URL`), the agent works on your documents there instead of on a panel:

| It can | With |
|---|---|
| **Find, read and draw** your documents | `cloud_list_docs`, `cloud_read_doc`, `cloud_create_doc` |
| **Change one** while people edit it, with the same commands | `cloud_edit_doc` |
| **See one** as a PNG, also as a case of its animation ends | `cloud_look` |
| **Rename one** in your list | `cloud_rename_doc` |
| **Delete one**, or **make a link** that opens it to others | `cloud_delete_doc`, `cloud_share_doc` |
| **Save, compare and restore versions** | `cloud_versions`, `cloud_save_version`, `cloud_version_compare`, `cloud_version_restore` |
| **Link a repository** and apply or discard what its connector proposes | `cloud_link_repo`, `cloud_proposals`, `cloud_proposal_accept`, `cloud_proposal_reject` |
| **See your teams** | `cloud_teams`, `cloud_team_members` |

`cloud_delete_doc` and `cloud_share_doc` ask you first, in your MCP client, and do nothing unless you say yes. If your
client cannot ask, they refuse and give you the link to do it yourself.

Every drawing tool takes `spec` (inline JSON), `text` (`.oak`, Mermaid, D2, Structurizr or
Excalidraw JSON) or `path` (`.json`, `.oak`, `.mmd`, `.d2`, `.dsl`, `.excalidraw`). Output files go to
`outDir` (default `./out`).

**The agent works on the canvas you have open.** `canvas_state` tells it which file you are
looking at and what you selected, with its JSON. `canvas_screenshot` gives it a picture with your
selection outlined. `canvas_edit` changes the diagram with small operations (`set`, `add`,
`delete`, `move`, `replace`), checks the result and saves it; on a JSON file only the lines that
changed are rewritten. It also takes `{ op: "command", name, args, page? }` to run any editor
command; `cloud_edit_doc` takes the same operations. All of them enter or none does, and a refusal tells every error.
The commands come from the same registry the web editor uses (one implementation: the editor and the agent behave the
same, and `delete`, `move` and `rename` follow the editor's rules). `command_help` lists them and gives their arguments;
with `OAK_TOOLS=all` each one is also a tool:

- `add_node` adds a node (flow, architecture, state, er, class) with an id made from its label,
  optionally inside a lane, zone, namespace or composite state, at `x`, `y` and connected
  (`from`, `to`, `edgeLabel`).
- `set_text` changes the visible text of a node, zone, lane, edge, free shape or mind map idea;
  with `followId` a node id follows its new text.
- `set_fields` writes inspector content fields (kind, tech, icon, stereotype, lines, columns,
  attributes, methods, entry/do/exit/note, width, variant, box3d, multiplicities, rows...) validated
  by the schema of each type; `null` clears a field.
- `diagram_settings` changes the diagram root: `title`, `kicker`, `lead`, `direction`,
  `iconColor` and `legend`; `null` clears a field.
- `lock` locks or unlocks node positions.
- `connect` adds a connection between two nodes with `kind`, `label`, `preset`, `start`/`end`
  markers, `line`, multiplicities (`fromCard`, `toCard`) and roles (`fromRole`, `toRole`); in ER it
  takes `fromColumns` / `toColumns`, binds the relation or adds the missing FK column, and a second
  relation between the same tables needs a free `fk` column or explicit columns. It never
  duplicates an existing connection.
- `relation_key` sets the foreign key of an ER relation: `action` `auto` binds it (or adds the
  missing FK column), `set` uses `fromColumns` / `toColumns`, and `clear` unbinds it.
- `move` pins nodes and zones, and moves free shapes and comments.
- `nudge` shifts nodes, zones, free shapes and comments by `dx`, `dy` from where they are.
- `style` sets node `fill` / `stroke` (`#rrggbb`, a palette name or a colour of the file), the `class` of any element, `status` and the text look (`textColor`, `font`
  `sans|serif|mono|hand`, `fontSize` 8-48, `align`, `valign`), connection `route`
  (`ortho`, `curved`, `straight`), `line` (`solid`, `dashed`, `dotted`), `weight`
  (`thin`, `normal`, `thick` or a number from 0.5 to 24) and `color`, and the colour of free shapes; `null` clears a field.
  It also sets the `shadow` of nodes and free shapes (`none`, `soft`, `deep`, `hard`) and the `motion`
  (`none`, `dashes`, `dot`, `glow`), `speed` (`slow`, `normal`, `fast`) and `travel` (`forward`, `back`, `both`) of connections
  and free arrows, the border of a node (`line`, `weight`) and the `opacity` of anything. The fine look goes here too: `radius`, `dash`, the
  gradient (`fillTo`, `fillAngle`), the shadow in numbers (`shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`),
  `headSize`, the packets that always pass through a connection (`carry`, `every`) and an own animation in `motion`.
- `style_rule` makes, changes, renames, orders and removes the named styles and colours of the file: `action` `set_style`,
  `rename_style`, `move_style`, `remove_style`, `set_color`, `rename_color` or `remove_color`. A rename changes every use. Removing one in
  use is refused and says where it is used, unless `force` is on. In a pages file, `level` picks the shared ones (`file`) or those of the page.
- `rotate` turns nodes and free shapes around their own centre: `angle` sets the final turn, `by` adds degrees to it.
  Everything else stays in place, and locked nodes do not turn.
- `order` changes the layer order like the editor (`to`: `front`, `back`, `forward`, `backward`) without you computing `z`: `forward` and `backward` take exactly one id, `front` and `back` keep the relative order of several ids, and only the `z` values that change are written (nothing if they are already there). Prefer it over setting `z` with `style`.
- `table_edit` adds or removes rows and columns and edits the text of a cell in a `table` or `list` shape.
- `delete` removes elements and the connections that use them; deleting a zone or lane hands its contents over like the editor.
- `align`, `distribute` (needs 3 nodes), `auto_arrange` (locked positions stay), `reparent` (moves nodes and zones into another lane, zone, namespace or composite state, or `root`), `group` (groups or ungroups free shapes; boxes and zones go in a new zone, and `ungroup` takes a zone away and keeps what it holds), `rename` (updates connections, comments and animation steps), `duplicate` (copies the connections between the copies), `paste` (pastes copied nodes at `x`, `y`), `reverse_edge` and `reconnect_edge` do what the matching editor actions do.
- `edge_route` sets or clears an edge's manual `via` points, fixed `exit` / `enter` sides, `labelAt` and `reset`.
- `part_add`, `part_delete`, `part_duplicate`, `part_rename` and `part_key` edit sequence, mind map,
  gantt, gitgraph, chart and wireframe drawings.
- `chart_edit` edits the data, series, categories and kind of a chart; `gantt_edit` edits links,
  tasks, progress, dates, collapsed sections, baseline, markers and holidays of a Gantt chart.
- `animation_edit` edits the playback of any diagram: preset, length and loop, and its steps (write the automatic order as
  steps, add, change, move, remove, clear). Steps count from 0 and follow the elements when these are renamed or deleted.
  Each step also holds actions (`send`, `play`, `set`, `show`, `hide`), named by their `path`: `add_action`, `update_action`,
  `move_action`, `indent_action` and `remove_action`.
- `motion_define` makes, changes, renames and removes the animations of the file; `packet_define` does it with its packets
  and its own icons. `level` and `force` work as in `style_rule`.
- `page_add`, `page_rename`, `page_move` and `page_delete` manage the pages of any document. In a document with one page,
  `page_add` keeps what it has as the first one.
- `replace` swaps the whole document in file mode (for example to restore a version).
- A connection is named `"from->to"` (or by its JSON path, like `edges.2`).
- In a document with several pages, `page` picks the page (default: the one open in the panel).

The panel shows each change at once as one undo step, with a note that says what the
agent changed and an **Undo** button. If the panel was opened by another process (the CLI or another
session), the agent finds it through `open-arch-kit-live.json` in the temp folder.

**Without the panel (file mode).** Give `path` (an absolute `.json` or `.oak` path) instead of
`file` to `canvas_edit` and `explain_element` (and to the command tools of `OAK_TOOLS=all`): they read,
check and write that file directly (through a temp file and a rename).
`diagram_create` makes a new file from a template or a type, `diagram_open` returns its check,
its `.oak` text and its JSON, and `diagram_save` writes new content (any supported text, a spec or
operations), refuses an invalid result without touching the file, and can render `svg`, `png`,
`pdf` or `html` next to it.

**Prompts and resources.** The server also gives two prompts, `flowchart_from_description` and
`architecture_from_codebase`, and these resources: `open-arch-kit://docs/guide`,
`open-arch-kit://docs/dsl`, `open-arch-kit://templates` and `open-arch-kit://templates/{id}`.

Things to ask for:

- *"Draw the deployment of this service with GCP icons and save it next to the code."*
- *"Turn the Mermaid in our README into a diagram I can edit."*
- *"Open the live panel on `docs/diagrams` and mark the new cache as proposed."*
- *"Map this repository, then tell me what changed since `docs/architecture.json`."*
- *"Look at what I selected and split it into two services."*
- *"Read the open comments and answer the ones you can fix."*
- *"Start a C4 context diagram from a template and add our payment provider."*
- *"Explain the `api` box: who calls it and where is it in the code?"*

## Map your code, catch drift

```bash
node dist/cli.js discover . --out docs/architecture.json   # draw the map of this repo
node dist/cli.js drift . --diagram docs/architecture.json   # exit 1 when the code moved on
node dist/cli.js drift . --diagram docs/architecture.json --write   # bring the map up to date
```

This is the map of open-arch-kit itself, made by `discover --depth packages` and not touched by hand
([`examples/code-map.json`](examples/code-map.json)):

<p align="center">
  <img src="docs/examples/code-map.png" width="900" alt="Map of the open-arch-kit repository made by discover: the command line, the panel, the server and the databases they use">
</p>

- **How it reads code:** with [tree-sitter](https://tree-sitter.github.io/) grammars compiled to
  WebAssembly, the same kind of parser CodeGraph and editors use. An import inside a comment or a
  string never becomes an arrow. Nothing native is built: it installs on Windows, macOS and Linux
  as is. Tests, fixtures, build output, `node_modules`, `bin/` and `obj/` are skipped.

  | Language | Parts come from | Arrows come from |
  |---|---|---|
  | TypeScript / JavaScript (also `.vue`, `.svelte`) | package.json, workspaces, tsconfig paths | `import`, `export … from`, `import()`, `require()` |
  | Python | pyproject, requirements | `import`, `from … import`, relative imports |
  | Go | go.mod | imports under the module path |
  | Java | pom.xml, Gradle | `package` + `import` (static and wildcard too) |
  | C# / .NET | .csproj, .sln, Directory.Packages.props | `ProjectReference`, `namespace` + `using` |
  | PHP | composer.json (psr-4) | `namespace` + `use`, `require` / `include` |
  | Ruby | Gemfile | `require`, `require_relative` |
  | Rust | Cargo.toml, workspaces | `path` dependencies, `use crate::` / other crates |

  Kotlin is read if you install the optional grammar
  (`npm install @tree-sitter-grammars/tree-sitter-kotlin`); without it, Kotlin files count but
  give no arrows. VB.NET files count but give no arrows (no WebAssembly grammar exists).
- **Services:** databases, queues, caches and cloud services come from real imports and declared
  dependencies (npm, PyPI, Go modules, Maven, NuGet, Composer, gems, crates) and from
  docker-compose images: PostgreSQL, MySQL, SQL Server, Oracle, SQLite, MongoDB, Redis, Kafka,
  RabbitMQ, NATS, Elasticsearch, and GCP, AWS and Azure services.
- **What it draws:** one box per package, or per folder of its source root (`src/`, `lib/` or
  `app/`) with `--depth modules` (the default). Frameworks set the icon: NestJS, Next.js, React,
  Vue, Angular, Fastify, FastAPI, Django, Spring Boot, ASP.NET, Laravel and Symfony.
- **Speed:** about 1 s for this repo (340 files).
- **Proof on every arrow:** each connection keeps up to 5 `file:line` references in `evidence`.
  Hover an arrow in the panel or the SVG to see them.
- **Drift that respects your edits:** boxes are matched by their `source` folder, not by name.
  Rename them, move them, add boxes of your own: `drift` only checks what came from the code,
  and it compares the connections too. `--write` adds what is new, removes what is gone and keeps
  the rest.

In CI, run `drift` after the tests. It exits 1 when the map no longer matches the code.

## Bring the diagrams you already have

Import them, then keep editing in `.oak`. What does not carry over is listed in the output.
Nothing is dropped without a note.

| From | What converts |
|---|---|
| **Mermaid** | flowchart, sequenceDiagram, erDiagram, classDiagram, stateDiagram, mindmap, gitGraph, gantt, pie, xychart, architecture |
| **D2** | shapes, connections and containers, as an architecture diagram |
| **Structurizr DSL** | the model and its relations, as a C4 architecture diagram |

To go back out, `--to mermaid` (or the export menu of the panel) writes Mermaid text for
a wiki or a README. Named styles go both ways: `classDef`, `class`, `style` and `linkStyle`.

<table>
  <tr>
    <td width="40%">

```
flowchart LR
  subgraph store[Store]
    A([Start]) --> B[Scan the product]
    B --> C{Price up to date?}
    C -->|yes| F[Show the price]
    F --> G([End])
  end
  subgraph core[Price service]
    C -->|no| D[Ask the price API]
    D --> E[Read the price in PostgreSQL]
  end
  E --> F
```

</td>
    <td width="60%"><img src="docs/examples/imported.png" alt="The same Mermaid flowchart drawn by open-arch-kit, with two lanes"></td>
  </tr>
</table>

<sub>[`examples/imported.mmd`](examples/imported.mmd), drawn as it is. `convert examples/imported.mmd --to oak` makes an editable `.oak` file from it.</sub>

## SQL and live databases

Any ER diagram goes out as SQL for five dialects (PostgreSQL, MySQL, MariaDB, SQLite and
SQL Server):

```bash
node dist/cli.js convert node_modules/oak-format/lib/examples/er.json --to sql --dialect mysql --out schema.sql
```

Only `er` diagrams convert to SQL; the default dialect is PostgreSQL. In the panel, the SQL
section of the export menu copies or downloads `<name>.<dialect>.sql` and remembers the last
dialect.

An entity id is the SQL table name and `label` is an optional display name; generated ER ids use
`_` (`pedido_cliente`, `entidad_2`). A relation can store its foreign-key columns in `fromColumns` /
`toColumns`: `fromColumns[i]` pairs with `toColumns[i]`, the many side holds the key, and N:N has
no columns (SQL creates a join table). Several relations may join the same two entities. A bound
relation exports its exact key; if a named column or entity is missing, the loss is reported and
the relation falls back to name matching. An unbound relation matches by name and adds missing
columns with a loss note. 1:1 adds a unique constraint. Dotted ids are schema-qualified:
`ventas.pedidos` is written `"ventas"."pedidos"`.

Go the other way from a live database schema (tables, columns, keys and relations; never row
data):

```bash
node dist/cli.js discover-db --url-env DATABASE_URL --out docs/db-er.oak     # or .json
node dist/cli.js discover-db --sqlite data/tienda.db --out docs/db-er.json
```

`--schema` (repeatable), `--tables a,b` and `--dialect` filter the catalog. `--timeout <seconds>` is how
long to wait for the database in all (15 by default): raise it for one that is large or slow. `--full` (off by
default) also reads indexes, views, stored procedures and functions, checks, triggers and column
details, and prints them as a text report on stderr (stdout stays only the diagram). The report is
capped at about 40,000 characters and says how much it left out. Bodies of views, routines and
triggers are read only to find what they use and are never kept. The command prints
the masked source, the table/relation count and any warnings, and names the diagram after the
database. Each foreign key becomes its own relation with its columns in `fromColumns` /
`toColumns` (many-to-many and column-less relations stay one per pair); if the referenced columns
cannot be named, the relation stays unbound. The MCP tool `discover_database` does the same with
`urlEnv`, `sqlitePath`, `dialect`, `schemas`, `tables`, `timeoutSeconds`, `full` (returns the report before the
diagram) and optional `outPath` (`.oak` or `.json`). The local panel's
web import dialog (checkbox *Also draw indexes, views and stored procedures*) uses the local-only `POST /api/discover-db` route, which the cloud server does
not expose. PostgreSQL,
MySQL/MariaDB and SQL Server use optional drivers (`npm i pg mysql2 mssql`); SQLite uses Node's
built-in `node:sqlite` (Node 22.5+).

**Security:** a connection URL carries a password, so never log it, write it to disk, put it in
an error message, echo it in tool results or send it to the model. Use `--url-env` /
`urlEnv` (the name of an environment variable); `--url` exists for one-off local use but stays
in the shell history. URLs are always masked as `usuario:***@host`. Introspection only reads
schema metadata (`information_schema`, `pg_catalog`, `sys.*`, `PRAGMA`) and uses read-only
sessions where the driver allows it (PostgreSQL read-only transaction, MySQL/MariaDB
`START TRANSACTION READ ONLY`, SQLite `readOnly`). The `discover_database` MCP tool has no
`url` argument.

## From the terminal

```bash
node dist/cli.js render node_modules/oak-format/lib/examples/flow.json node_modules/oak-format/lib/examples/gantt.json   # SVG + PNG in ./out
node dist/cli.js render node_modules/oak-format/lib/examples/aws.json --formats svg,png,pdf,html --out out/aws
node dist/cli.js render plan.oak flow.mmd system.d2 model.dsl              # any source format
node dist/cli.js convert flow.mmd --to oak --out flow.oak                   # also --to json | mermaid
node dist/cli.js convert schema.json --to sql --dialect postgres --out schema.sql   # ER to SQL (5 dialects)
node dist/cli.js discover-db --sqlite datos/tienda.db --out db-er.json     # live schema to ER (metadata only)
node dist/cli.js discover . --out map.json --depth packages              # map of the code
node dist/cli.js drift . --diagram map.json --json                       # drift as JSON
node dist/cli.js live node_modules/oak-format/lib/examples --lan          # panel open to your network
node dist/cli.js serve --port 4900                                        # collaborative server (cloud/, PGlite)
node dist/cli.js link . --to http://localhost:4900 --only arch            # push this repo's diagrams to it
```

`link` keeps its document ids in `<repo>/.open-arch-kit/link.json` (per-repo state, one entry per server; a repo that
only has the older `.diagram-kit/link.json` keeps using it). See
[cloud/README.md](cloud/README.md) for the server, `--mode cloud` and personal tokens.

While you change the code, `npm run dev -- <command>` runs the same CLI from source.

## Check a drawing

`lint` looks at the finished drawing and says what a person would see wrong: boxes that overlap,
lines through a node, labels on top of each other, small text, low contrast.

```bash
node dist/cli.js lint checkout.oak
node dist/cli.js lint docs/ --profile presentation --themes light,dark --widths 930,358
node dist/cli.js lint docs/ --write-baseline visual-baseline.json      # accept what there is today
node dist/cli.js lint docs/ --baseline visual-baseline.json            # only new or worse blocks
node dist/cli.js lint checkout.oak --fix --dry-run                     # show the fix, write nothing
```

Exit codes: `0` pass, `1` blocking findings, `2` wrong command or configuration, `3` something could
not be measured. An `oak-lint.json` beside the diagram, or in the current folder, can set `profile`,
`themes`, `widths`, `skip`, `limits` and `exceptions`; each exception needs a `reason`:

```json
{ "profile": "strict", "exceptions": [{ "rule": "G04", "subject": ["api", "db"], "reason": "on purpose", "until": "2027-06-30" }] }
```

`--fix` does not move lines placed by hand, unless you add `--manual-routes`. Agents have the same
check in the MCP tools `diagram_lint` and `diagram_autofix` (without an account, or with
`OAK_TOOLS=all`).

## Exports

| Format | Notes |
|---|---|
| SVG | the drawing, with fonts and icons inline |
| PNG | 2× by default; the panel can also copy it |
| PDF | one page that fits the drawing; a multi-page file gets one page per diagram |
| HTML | a standalone page; a multi-page file gets one tab per page |
| JSON / `.oak` | the source, converted in either direction |
| Mermaid | `.mmd` text for wikis and READMEs |
| SQL | `CREATE TABLE` for ER diagrams in PostgreSQL, MySQL, MariaDB, SQLite and SQL Server (`convert --to sql --dialect …`) |

## The live panel

The drawing fills the window. The tools are below, and the code, the inspector, the styles, the comments and the list of
elements open from the bar on the right. It uses React 19, TypeScript,
Tailwind 4, Zustand and Zod, and Vite builds it from [`web/`](web).

- **Canvas** (every type): click to select, edit in the inspector, add from the palette,
  <kbd>Del</kbd> and <kbd>Ctrl</kbd>+<kbd>D</kbd>, one undo step per change.
  - **Flow, architecture, ER, class, state:** drag with an 8 px snap and guides, drop into zones
    or lanes, connect from the blue dots, align boxes. **Auto-arrange** clears the
    manual positions.
  - **Sequence:** drag a participant to reorder; renaming a participant updates its messages.
  - **Mind map:** drop a node on another to move the branch; <kbd>Tab</kbd> adds a child,
    <kbd>Enter</kbd> a sibling.
  - **Gantt:** drag a bar to move its start (working days respected), drag its right edge to
    change the duration; dependencies are chips in the inspector. Holidays, deadline lines (drag them
    too), colors per section or task, summary bars, bar text and the critical path are set from the
    inspector.
  - **Git graph:** add commits, branches, merges and tags from the selection.
  - **Chart:** edit the numbers in a table (categories × series).
  - **Wireframe:** drag a control to reorder it or move it into another container or screen.
- **Free drawing** (on every type): pick a tool — <kbd>R</kbd> rectangle, <kbd>O</kbd> ellipse,
  <kbd>D</kbd> diamond, <kbd>T</kbd> text, <kbd>A</kbd> arrow — and drag on the canvas, or click
  for a default size. Shapes snap like nodes, resize from their handles, and a double-click edits
  their text in place. <kbd>Ctrl</kbd>+<kbd>G</kbd> groups them, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>
  ungroups. They are saved in `shapes` and appear in every export.
- **Find**: <kbd>Ctrl</kbd>+<kbd>F</kbd> searches labels, titles, ids and shape text (accents and
  case do not matter), shows how many there are, and moves the view to each match.
- **Pages**: a `pages` file holds several diagrams, one tab each. Switch, rename (double-click),
  reorder (drag), add from a starter or delete. One undo history covers every page; `render`
  writes one image per page and a single multi-page PDF.
- **Comments**: press <kbd>C</kbd> and click the canvas or an element. Comments are numbered pins
  that follow their element and never appear in exports. The comments panel lists the threads:
  reply, resolve, reopen, delete, or jump to a pin.
- **Code**: highlighting for JSON and `.oak`, line numbers, errors on their line, autocomplete
  (<kbd>Ctrl</kbd>+<kbd>Space</kbd>).
- **Library**: the styles, colours, animations, transitions, effects, constants, templates and packages of the file. Make one,
  see it in a sample and give it to many pieces.
- **Animation**: make a scene by steps and play it on the canvas.
- **Inspector**: the title, technology, icon, zone, lane and connection fields of the selection.
- **Read-only sources** (Mermaid, D2, Structurizr) show a banner with **Convert to .oak** to make
  them editable.
- **Autosave**, or <kbd>Ctrl</kbd>+<kbd>S</kbd>. When the file changes on disk and you have
  unsaved edits, the panel asks before it overwrites them.

<details>
<summary><b>Keyboard</b></summary>

| Key | Action |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | save |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> · <kbd>Ctrl</kbd>+<kbd>Y</kbd> | undo · redo |
| <kbd>Alt</kbd>+<kbd>C</kbd> · <kbd>Alt</kbd>+<kbd>B</kbd> | show or hide the code · the file list |
| <kbd>Del</kbd> · <kbd>Ctrl</kbd>+<kbd>D</kbd> · <kbd>Ctrl</kbd>+<kbd>A</kbd> | delete · duplicate · select all |
| Arrows | move the selection 8 px (<kbd>Shift</kbd>: 1 px); with nothing selected, go to the next file |
| <kbd>F2</kbd> | edit the text of the selection |
| <kbd>V</kbd> <kbd>R</kbd> <kbd>O</kbd> <kbd>D</kbd> <kbd>T</kbd> <kbd>A</kbd> · <kbd>C</kbd> | select, rectangle, ellipse, diamond, text, arrow · comment |
| <kbd>Ctrl</kbd>+<kbd>G</kbd> · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd> | group · ungroup shapes |
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | find on the canvas |
| <kbd>Tab</kbd> · <kbd>Enter</kbd> | mind map: add a child · a sibling |
| <kbd>F</kbd> or <kbd>0</kbd> · <kbd>1</kbd> · <kbd>+</kbd> <kbd>-</kbd> | fit · 100 % · zoom |
| <kbd>Esc</kbd> | cancel the drag, clear the selection, back to the select tool |
| <kbd>Shift</kbd>+click | select more than one |

On a Mac, use <kbd>⌘</kbd> where the table says <kbd>Ctrl</kbd>.
</details>

## How it works

<p align="center">
  <img src="docs/examples/how-it-works.png" width="900" alt="Files, you and your agent feed the source reader; it builds a typed spec; renderers draw SVG for the live panel, the exports and Mermaid or .oak text">
</p>

<sub>This diagram is open-arch-kit text too: <a href="https://github.com/CTroncoso11/oak-format/blob/main/engine/examples/how-it-works.oak">how-it-works.oak</a>.</sub>

Every source (JSON, `.oak`, Mermaid, D2, Structurizr) becomes one spec that a Zod schema checks.
Each type has one renderer that turns the spec into SVG, and every output starts from that SVG:
the panel, PNG, PDF and HTML. The `.oak` parser and the converters are plain TypeScript
without Node APIs, so the panel runs the same code in the browser. `toOak(parseOak(text))` keeps
the text stable, and the tests check this for every type.

<details>
<summary><b>Repository layout</b></summary>

| Path | What |
|---|---|
| `oak-format/engine/` | the engine, in the [oak-format repository](https://github.com/CTroncoso11/oak-format): Zod schemas, the `.oak` language, ELK layout, routing and one renderer per type, assets and notices |
| `src/pages.ts`, `src/comments.ts` | multi-page documents and comment anchors |
| `src/convert/` | Mermaid, D2 and Structurizr importers, Mermaid exporter |
| `src/discover/`, `src/map.ts` | repository discovery and drift report |
| `src/source.ts` | reads any format and points errors to their line |
| `src/api.ts` | diagram exports, shared by the CLI and MCP |
| `src/live.ts` | the panel server: HTTP API, server-sent events, static files |
| `src/canvas.ts`, `src/canvas-ops.ts`, `src/json-patch.ts` | the agent on the open canvas: panel discovery, edit operations, minimal JSON rewrites |
| `src/cli.ts`, `src/mcp.ts` | entry points |
| `web/` | the React panel |
| `assets/` | `page-player.js` and the record of the icons left out of each library |
| `cloud/` | the collaborative server: accounts, documents, live sync, versions and packages |
| `docs/` | spec guide, `.oak` grammar, gallery images |
| `examples/` | the Sankey, topic and Mermaid examples and the code map; the other examples live in `oak-format/engine/examples` |
| `scripts/` | gallery, icon catalogue, npm package and the checks of [docs/REVIEW.md](docs/REVIEW.md) |
</details>

## Tests

```bash
npm test               # server, renderers, .oak, converters and real databases (Vitest)
npm run test:no-docker # the same without the tests that start a database in Docker
npm run test:all       # plus the panel tests in web/
npm run test:coverage  # report in out/coverage
```

`npm test` needs Docker running: [Testcontainers](https://testcontainers.com) starts PostgreSQL, MySQL, MariaDB and
SQL Server, checks that Oak reads a diagram back from each one, and removes them at the end. The first run downloads
the images (about 3 GB). The SQL Server image is Microsoft's Developer edition: running the tests accepts its licence.

## Updating the pictures

The images in [`docs/examples/`](docs/examples) are in git. Make them again when an example or
the style of a renderer changes, and look at each one before you commit:

```bash
npm run examples                  # all of them (about 30 s, uses Chrome)
npm run examples -- sequence er   # only these, by name
npm run examples -- panel         # the panel screenshot
```

- The list is `GALLERY` in [`scripts/examples.ts`](scripts/examples.ts): image name → file in
  [`examples/`](examples) or in the examples of the `oak-format` package (`engine/examples/`). Any source format works.
- **New example:** add the file to `examples/`, add a line to `GALLERY`, run
  `npm run examples -- <name>`, then add it to the table above.
- **Code map:** `npm run examples -- code-map` runs `discover --depth packages` on this repo again, saves
  `examples/code-map.json` and draws it.
- **Panel:** opens the engine's `er.json` as `.oak`, with a few other examples, from a scratch folder.
  No local path or private file shows in the picture.
- `npm run gallery` makes the icon catalogue: `docs/catalog-theme.png` and `docs/catalog-brand.png`.

## Cloud icons

Services use the official icons of their owners, always in their own colours: `"tech": "gcp.cloudrun"` gives a box the icon
and the subtitle, and `"icon"` picks any other. The libraries (AWS, Google Cloud, Azure, Cisco, IBM, Salesforce and more)
come with [oak-format](https://github.com/CTroncoso11/oak-format), with the terms of each owner beside them. The guide shows
[how to find and use them](https://openarchkit.dev/docs/icons/).

## Known limits

- The layout is automatic. It is clean in most cases, but not as fine as an SVG drawn by hand.
  To change it, reorder nodes and edges, or set `direction`, `aspect` or a node's `width`.
  The panel keeps the positions you drag.
- Architecture zones do not wrap into rows (`aspect` has no effect when there are zones).
- Lato loads from Google Fonts. Offline, Segoe UI is used.
- The editor speaks English and Spanish: it starts in the language of the browser and the ES/EN button changes it. All its
  texts live in `src/i18n`. The spec guide, the CLI and the MCP server are in Spanish.
- The words a drawing adds by itself (legend, status tags, the plan header) follow the `lang` of the diagram: Spanish unless
  it says `lang en`. A diagram created with the editor in English says it.

## Licence

The code is open to read, and it is *source available*, not open source: there is one limit, on products that compete with Oak.

You may read, use and change Oak, and put it in your own products, also in the ones that you sell. It is free. In exchange,
keep the notices of Oak and the address of its licence in each copy of any part that you give, and do not offer a product that
competes with Oak. The licence is [PolyForm Shield 1.0.0](https://polyformproject.org/licenses/shield/1.0.0): its full text is
in [`LICENSE.md`](LICENSE.md).

The part that reads `.oak` and draws it is open source: [oak-format](https://github.com/CTroncoso11/oak-format), Apache 2.0.

The notices of the work of other people are in [`THIRD_PARTY.md`](THIRD_PARTY.md), and those of the engine and its icons in
[the one of oak-format](https://github.com/CTroncoso11/oak-format/blob/main/engine/THIRD_PARTY.md).

## Take part

Found a bug or have an idea? [Open an issue](https://github.com/CTroncoso11/open-arch-kit/issues).
[`CONTRIBUTING.md`](CONTRIBUTING.md) says how to work on the code. A security problem goes in private:
[`SECURITY.md`](SECURITY.md) says how.

---

<p align="center">
  <img src="docs/logo.svg" width="40" height="40" alt="Oak">
</p>
<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="https://editor.openarchkit.dev">Editor</a> &nbsp;·&nbsp;
  <a href="https://openarchkit.dev/docs/">Guide</a> &nbsp;·&nbsp;
  <a href="https://github.com/CTroncoso11/oak-format">oak-format</a>
</p>
