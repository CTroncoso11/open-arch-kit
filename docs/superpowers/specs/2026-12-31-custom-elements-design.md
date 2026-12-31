# Custom elements: templates with parts and ports

Status: waiting for approval. Nothing is built.

## Why
A person wants to make their own elements, with places for texts, an icon and ports, and sets of them (first: software
architecture). Today a template (`format 4`) only gives fields to a box; it cannot say what is inside or where.

## Goals
- A template can have **parts** (text, icon, figure, line, status) and **ports**.
- A box that uses it only fills in the texts. A change in the template reaches each box that uses it.
- A connection ends at a port: `payments.sql -> db`.
- A visual editor to draw an element, with no code.
- A ready set for architecture, as a package.
- The same in each diagram with boxes: architecture, flow, state and class.

## Non-goals
- An element inside another element. Boxes that contain real boxes are still zones.
- Formulas, conditions or scripts in a template.
- ER tables, gantt, chart, mindmap, sankey: their pieces are made from data.

## Approaches
1. Engine and set first, visual editor later. Smaller steps; a person writes text to make an element.
2. **All of it: engine, set and visual editor.** Picked by the user. Bigger; a change of format costs more.
3. An SVG with marked places. Free drawing, but no edit in the editor and hard to keep safe. Dropped.

## Format (my proposal)
New format 6, put by itself when a file uses parts or ports. Older files do not change.

    template service [w: 220, h: 96, icon: server]
      part version [kind: text, at: top-right, x: 14, y: 12, sample: "v2.1"]
      part rule [kind: line, at: top, y: 62]
      part team [kind: text, at: bottom-left, x: 14, y: 12]
      part health [kind: status, at: bottom-right, x: 14, y: 14]
      port http [side: left]
      port sql [side: right]
      port events [side: top]

    payments "Payments" [as: service, parts: { version: "v2.1", team: "Billing", health: ok }]
    payments.sql -> db

- `title`, `sub` and `icon` are parts that each box already has; a template can move them.
- A part sticks to one of 9 anchors, with a distance. So it keeps its place when the box grows.
- Text that does not fit is cut with "…". An empty part is not drawn.
- A port has a side and a place along it (0 to 1; the ports of a side share it evenly by default).
- `box.port` is the grammar that the endpoint rows already use (`render/row-ends.ts`). A box id that is equal wins, then
  the row, then the port. A port that does not exist is an error with the list of the right names.
- A template based on another (`as`) adds parts and ports, or changes them by name.
- Packages carry parts and ports with their templates. The limits: 24 parts and 16 ports for each template.

## Editor
- "Elements" panel, over the templates panel of today: list with a picture of each one, new, copy, delete.
- Drawing view: tools on the left, the element in the middle, the selected part on the right. Drag, resize, arrow keys,
  undo. Ports slide along the border. A sample size control shows how it grows.
- "Make an element from this box" in the menu of a box.
- On the canvas: drag an element from the shapes list; double click on a text to fill it; ports show on hover and a
  connection sticks to them.
- Screen texts in Spanish and English.

## The set
`oak/architecture`: service, API gateway, database, queue, cache, function, web app, mobile app, external system, storage.
Each with ports, version, team and status. Works on light and dark pages.

## Safety
Names and texts of parts go through the same escaping as titles. Packages of other people are checked with the same rules.

## Order of work
1. Engine: format, rules, drawing of parts. 2. Ports and routes. 3. The set. 4. Panel and drawing view. 5. Canvas:
texts and ports. 6. Commands for agents and guides. Each step with its tests.

## Left to the builder
Exact names of the fields if one collides, look of the handles, icons of the tools.
