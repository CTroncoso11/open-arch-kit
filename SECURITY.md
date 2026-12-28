# Security

## Report a problem

Please do not open a public issue for a security problem. Use the
[private report form](https://github.com/CTroncoso11/open-arch-kit/security/advisories/new) of this repository: only the
maintainer sees it.

Say what a person could do with the problem, the steps to see it, and the version or the address where you saw it. A small
`.oak` file or a request that shows it helps a lot.

You get an answer as soon as possible. Oak has one maintainer, so please give some time to mend it before you publish it. If
you want, the notice of the fix says your name.

## What is covered

- The code of this repository and the npm package `open-arch-kit`, in their last version.
- The online editor, https://editor.openarchkit.dev.
- The engine is in [oak-format](https://github.com/CTroncoso11/oak-format). If you do not know in which part the problem is,
  report it here.

Older versions get no fixes: update to the last one.

## When you test

- Use your own computer: `npx open-arch-kit@latest serve` starts the whole server there, with its own database.
- In the online editor, use only your own accounts and diagrams. Do not read or change what belongs to other people, and do not
  send so many requests that the service gets slow.

## Good to know

- `live` and `serve` listen only on your computer unless you ask for more. In local mode everyone who reaches the server can edit
  every document: open it only to people you trust.
- `discover-db` needs the password of a database. Give it by the name of an environment variable (`--url-env`), never in a file
  or in the text of a request to an agent.
- [`cloud/README.md`](cloud/README.md) says how to put a server of your own on the internet, and which limits it has.
