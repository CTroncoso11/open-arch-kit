# open-arch-kit

Architecture diagrams that you and your AI agent draw together: flow, architecture, sequence, ER, class, state,
Gantt, mind map, Git graph, charts, wireframes, Sankey and event queues. Your agent can also draw them from your code or your database.
Animate them with scenes, transitions and effects, to show what happens step by step.
Choose the look: ready styles and effects, your own, or a package of the community.

- Online editor: https://editor.openarchkit.dev
- Community, with packages of styles, effects and icons: https://editor.openarchkit.dev/#/p
- Guide: https://openarchkit.dev/docs/
- Code: https://github.com/CTroncoso11/open-arch-kit

## Connect your agent

One command finds Claude Code, Codex and Cursor on your computer and connects them. You need Node 22 or newer.

```bash
npx -y open-arch-kit@latest connect            # your diagrams of the online editor
npx -y open-arch-kit@latest connect --local    # only the files of your computer
```

The first one opens the browser: check the code and press **Authorize**. Each command takes the place of the one before.
For another MCP client, add `--print` and paste the settings it shows.

Restart the agent and ask it, for example: *"read this repository and create its diagrams"*.

Your code and your database are read on your computer. Of a database, only the structure is read, never the rows.

## Without an agent

```bash
npx open-arch-kit@latest live .                                   # editor on the files of a folder
npx open-arch-kit@latest render diagram.json --formats svg,png    # draw a file
npx open-arch-kit@latest discover . --lang en --out map.json      # draw the architecture of your code
npx open-arch-kit@latest discover-db --url-env DATABASE_URL --full --out db.json
npx open-arch-kit@latest --help
```

PNG and PDF need Chrome or Edge (or `CHROME_PATH`). The command line and the tools of the agent speak Spanish for now; the
editor speaks Spanish and English. The editor gets its letters from Google Fonts.

## License

Free to use, to change and to put in your own products, also in the ones that you sell. In exchange, keep the notices of
Oak and the address of its licence in each copy of any part that you give, and do not offer a product that competes with Oak.
The licence is [PolyForm Shield 1.0.0](https://polyformproject.org/licenses/shield/1.0.0): its full text is in `LICENSE.md`.
The part that reads `.oak` and draws it is open source: `oak-format`, Apache 2.0.

The icon libraries keep the terms of their owners: see `assets/icons/*/NOTICE.md` and `notices/icons/si.md`. Some shapes
and icons have more terms, which `THIRD_PARTY.md` lists. The layout engine is the Eclipse Layout Kernel (EPL-2.0) in its WebAssembly build of
[elk-rs](https://github.com/openedges/elk-rs), where its source code is. The package has it without changes in
`node_modules/@openedges/elk-layout`, with its licence. `THIRD_PARTY.md` has its notice and those of the Rust libraries
inside it.
