# Working on Oak

Thank you for your interest. Bug reports, ideas and small fixes are welcome.

## Before you write code

- **A bug:** [open an issue](https://github.com/CTroncoso11/open-arch-kit/issues) with the steps, what you expected and what
  happened. A small `.oak` file that shows it is the best help. Take out private names first.
- **A new feature or a big change:** open an issue first and wait for an answer, so that you do not work for nothing.
- **A security problem:** never in an issue. [`SECURITY.md`](SECURITY.md) says how to report it.
- **How a diagram is read or drawn:** that code is in [oak-format](https://github.com/CTroncoso11/oak-format), not here.

## Start

You need Node 22 or newer, and Chrome or Edge for the pictures.

```bash
git clone https://github.com/CTroncoso11/open-arch-kit.git
cd open-arch-kit
npm ci && npm ci --prefix web && npm ci --prefix cloud
npm run build
node dist/cli.js live examples     # the editor on a folder
node dist/cli.js serve             # the collaborative server
```

| Folder | What it has |
|---|---|
| `src/` | commands, importers, MCP server and command line, shared by all |
| `web/` | the editor, in React |
| `cloud/` | the collaborative server, in NestJS ([its document](cloud/README.md)) |

The editor and the agents use the same commands, in `src/commands/`. A new command goes there once, not in each of them.

## Check your change

```bash
npm run typecheck && npm run typecheck --prefix web && npm run typecheck --prefix cloud
npm run test:no-docker                    # commands, importers, MCP
npm test --prefix web                     # the editor
npm run test:no-docker --prefix cloud     # the server
```

`npm run review` also looks for faults as a person would: [`docs/REVIEW.md`](docs/REVIEW.md).

## How the code is written

- TypeScript without `any`: use the interface, the type or the schema that fits.
- Look for code that already does it before you write new code.
- Comments say why, not what. In English.
- Texts that people read go in `src/i18n`, in English and in Spanish.
- A fix comes with a test that fails without it.
- One subject in each pull request. The first line of a commit is a [gitmoji](https://gitmoji.dev) and a short sentence in
  English: `🐛 Keep the selection after an undo`.

## Your rights and ours

Oak is under the [PolyForm Shield License 1.0.0](LICENSE.md). When you send a change:

- You say that you wrote it, or that you have the right to give it.
- It stays yours, and you let the owner of Oak use it, change it and give it to others under this licence or any other one,
  for free and without an end date.
- Do not send code, icons or pictures of others without their name and their licence.
