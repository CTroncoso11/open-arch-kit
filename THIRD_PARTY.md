# Third-party notices

The npm libraries that are inside the built files are not here: each build writes their licences in `THIRD-PARTY-LICENSES.txt`.

The code that reads and draws `.oak`, its layout engine and its icons come from the `oak-format` package, with their own
`THIRD_PARTY.md` and `notices/`. Each build puts those notices after these ones.

## Fonts of the editor

[Lato](https://www.latofonts.com), Copyright (c) 2010-2014 by tyPoland Lukasz Dziedzic with Reserved Font Name "Lato", under the
SIL Open Font License 1.1: the text is beside the files, in `fonts/OFL.txt` of the built editor.

## Pictures of the cloud server

The server draws the pictures for the apps of the internet with [resvg](https://github.com/linebender/resvg), under the Mozilla
Public License 2.0, used as its authors publish it (`@resvg/resvg-js`), and with Lato and
[Cascadia Mono](https://github.com/microsoft/cascadia-code), under the SIL Open Font License 1.1: the texts are in
`cloud/assets/fonts/`. They are in the image of the server, not in the npm package.
