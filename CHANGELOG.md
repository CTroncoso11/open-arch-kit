# Changelog

All notable changes to open-arch-kit: the editor, the MCP server and the command line.

## [0.15.3] - 2027-01-02

### Fixed

- **The card of a packet.** When it has no room beside its packet, it can go a little farther, over or under it, to leave the boxes free. Before, it could hide the name of a box.

### Changed

- Uses [oak-format 0.13.3](https://github.com/CTroncoso11/oak-format/releases/tag/0.13.3).

## [0.15.2] - 2027-01-01

### Fixed

- **Sankey, with the pointer over it.** In an animated SVG, the moving lines of the bands now show when you point at them, and in `pulse` they do not all start at the same time.

### Changed

- Uses [oak-format 0.13.2](https://github.com/CTroncoso11/oak-format/releases/tag/0.13.2).

## [0.15.1] - 2027-01-01

### Fixed

- **Play shows the drawing when it has some brand icons.** With an icon that has its own gradient, like the one of Amazon CloudFront, the walkthrough showed an error in place of the drawing. The file of an animated SVG had the same problem. This is not new in 0.15.0.
- **Pictures with a marked piece.** The name of a piece cannot add code to the page that makes the picture.

### Changed

- Uses [oak-format 0.13.1](https://github.com/CTroncoso11/oak-format/releases/tag/0.13.1).

## [0.15.0] - 2027-01-01

### Highlights

- **Links to a page.** The address of the editor now names the page that you see, as in `#/d/<id>?page=payments`. Each page of the list has a button that copies its link, and links to share open on the page that you chose.
- **Agents get data, not sentences.** The tools of the MCP server answer in English, as JSON with fixed fields.
- **Agents see what looks wrong.** When an agent saves or looks at a diagram, the answer lists the problems, such as boxes on top of each other or a text that is hard to read.

### Improvements

- **New engine: oak-format 0.13.0.** It places the boxes and the lines with our own Rust package, in place of ELK. In our tests, a flow of 1,000 steps went from 354 ms to 189 ms. See its [notes](https://github.com/CTroncoso11/oak-format/releases/tag/0.13.0).
- The package takes 51 MB on disk. It took 62 MB.
- Zoom stays smooth on large diagrams.
- When you drag a box and stop, you see the final lines before you drop it.
- `discover` reads the code of a repository with up to three processor cores.
- The MCP server draws fewer images for the agents.

### Fixes

- When a tool refuses a color, a missing `format` or an unknown argument, it says how to fix all of them at once.

### Upgrading

- **Your drawings will look different.** The boxes that you did not place by hand can be in other places. Your files need no changes.
- **If a script reads the answers of the MCP tools**, change it: they are JSON in English now, not text in Spanish.
- Old links keep working. They open the first page.

[0.15.3]: https://github.com/CTroncoso11/open-arch-kit/releases/tag/0.15.3
[0.15.2]: https://github.com/CTroncoso11/open-arch-kit/releases/tag/0.15.2
[0.15.1]: https://github.com/CTroncoso11/open-arch-kit/releases/tag/0.15.1
[0.15.0]: https://github.com/CTroncoso11/open-arch-kit/releases/tag/0.15.0
