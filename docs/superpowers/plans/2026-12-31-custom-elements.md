# Custom elements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Native execution, picked by the user ("dale").

**Goal:** Templates with parts and ports, a visual editor for them, and a ready set for software architecture.

**Architecture:** A template and a box carry `parts`, a record by name; a port is a part with `kind: port`, so `ports` of a
UML component keeps its meaning. `expandFour` fills the parts of each box and turns `box.port` of a connection into its box,
its side and its place on it (`exit` + `exitAt`), so the four graph types need no code of their own. `nodeGroup`, which
wraps each box of the four types, draws the parts.

**Spec:** `docs/superpowers/specs/2026-12-31-custom-elements-design.md`

## Global Constraints
- Format 6, set by itself; older files are drawn the same, byte by byte.
- 24 parts and 16 ports for each template. 9 anchors. Code and test data in English; screen texts es + en.
- No `any` in TypeScript. No commit without the user's word.

## Review Focus
- A box whose id is `a.b` and a port `b` of box `a`: the box wins.
- Hostile text in a part (`<script>`, quotes): escaped. Part names `constructor`, `__proto__`: safe.
- A box smaller than its parts: texts are cut, never negative sizes.
- A box renamed or removed: its `box.port` connections follow it.
- A template deleted while boxes use its ports: a clear notice, the page still draws.

## Tasks
- [ ] 1. Engine `model/four/parts.ts`: types, limits, `partsProblems`, `fillParts`, `portEnds`; format 6 in `rules.ts`/`format.ts`.
- [ ] 2. Engine `dsl/parts.ts`: read and write `part` / `port` lines under a template, `parts: {…}` on a box.
- [ ] 3. Engine `render/nodes/parts.ts` in `nodeGroup`; `exitAt`/`enterAt` in the router.
- [ ] 4. Engine: rename, remove, names, notices, suggestions. Full suite + build.
- [ ] 5. Kit: the set `oak/architecture`, offered in the shapes list.
- [ ] 6. Web: elements panel with pictures, drawing view, "make an element from this box".
- [ ] 7. Web canvas: fill texts in place and in the inspector, connect to ports.
- [ ] 8. Commands for agents, guides es, tests, browser check.
