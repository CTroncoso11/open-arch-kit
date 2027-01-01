# Changelog

All notable changes to open-arch-kit: the editor, the MCP server and the command line.

## [Unreleased]

### Highlights

- **Links to a page.** The address of the editor now names the page that you see, as in `#/d/<id>?page=payments`. Each page of the list has a button that copies its link, and links to share open on the page that you chose.
- **Agents get data, not sentences.** The tools of the MCP server answer in English, as JSON with fixed fields.
- **Agents see what looks wrong.** When an agent saves or looks at a diagram, the answer lists the problems, such as boxes on top of each other or a text that is hard to read.

### Improvements

- Zoom stays smooth on large diagrams.
- When you drag a box and stop, you see the final lines before you drop it.
- `discover` reads the code of a repository with up to three processor cores.
- The MCP server draws fewer images for the agents.

### Fixes

- When a tool refuses a color, a missing `format` or an unknown argument, it says how to fix all of them at once.

### Upgrading

- **If a script reads the answers of the MCP tools**, change it: they are JSON in English now, not text in Spanish.
- Old links keep working. They open the first page.
