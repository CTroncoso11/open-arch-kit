# The collaborative server (`cloud/`)

A NestJS server so that several people (and the AI) can edit the same diagram at the same time. Diagrams live in a
database as Yjs documents; `.json` and `.oak` are exports.

- REST under `/api/cloud/*` (session, documents, versions, links).
- Live sync at `ws://<host>/sync/<docId>` with the `y-websocket` protocol.
- The built panel (`dist/web`). Each browser draws, exports and talks to its AI provider; the server syncs and saves,
  and only draws what the internet apps ask for (see below).
  The old drawing routes answer 410 and ask to reload the page.

## Local (one command)

```bash
npm --prefix cloud install       # once
npm run build:web                # once, or after you change the panel
npx open-arch-kit serve            # or: npm run dev -- serve
```

Open http://127.0.0.1:4900. No login: each person types a name, and everyone sees and edits all documents.
The data stays in `./.open-arch-kit-data` (PGlite, embedded Postgres; nothing to install). If only the old folder
`./.diagram-kit-data` exists, that one stays in use: nothing is copied.

Memory: the idle server uses about 220 MB (plus ~110 MB for the `open-arch-kit serve` process that starts it). PGlite
starts with `shared_buffers = 16MB` (`PGLITE_CONF` in `src/db/client.ts`) instead of the 128 MB of Postgres; its
WebAssembly heap is already at the 128 MB minimum that the module requires. For a shared server use Postgres
(`DATABASE_URL`), which loads none of that in the process.

Local mode answers only when the `Host` is `localhost`, `*.localhost`, an IP address, the name of this computer
or the one in `PUBLIC_URL` (421 otherwise): so a page with DNS rebinding cannot read or delete the diagrams.

Options: `open-arch-kit serve --port 4900 --data ./my-data`. `serve` runs `cloud/src/main.ts` with the `tsx` of
`cloud/` in a child process in local mode. If the dependencies are missing, it shows the exact command to install
them and exits with 1. `--mode cloud` starts cloud mode on `127.0.0.1` with PGlite, to try guests, expiry and Google
(with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` in the environment). `npm --prefix cloud start` also works (it reads
the variables below). `.open-arch-kit-data/` is in `.gitignore`.

## Connector and personal tokens

To connect an agent (Claude Code, Codex, Cursor) you do not need to copy a token: `npx -y open-arch-kit@latest connect
--to <server>` asks for permission in the browser (`/api/cloud/connect`, a 10-minute code in memory) and creates it
by itself.

```bash
npx open-arch-kit link . --to http://127.0.0.1:4900                  # local: signs in with your name, no token
npx open-arch-kit link . --to https://diagrams.example.com --token oak_…   # cloud
```

The token is created in the panel (**Tokens** button next to your name) and is shown only once; the server keeps only
its hash (`api_tokens`). It works as your session: `Authorization: Bearer <token>` in REST and in the WebSocket
`/sync/<docId>`; never in an address, which ends up in the logs of proxies. With a token you cannot create or revoke tokens, or open shared links.

The connector remembers which document belongs to each diagram in `<repo>/.open-arch-kit/link.json` (or in
`.diagram-kit/link.json` if the repo has only that one), per server (it is state of the repository: commit it to Git
if the team shares a server, or ignore it). If a class module disappears from the code, its document is not deleted:
it gets " · obsoleto" in the title and `meta.obsolete = true`, and it is recovered if the module comes back.

## Internet apps (Claude, ChatGPT)

In cloud mode, `<PUBLIC_URL>/mcp` is an MCP server. The person pastes that address in their app, signs in to Oak and
authorizes; the app uses the plan that the person already pays for there, and Oak only provides the tools. Oak calls no
model.

- **Claude**: Settings → Connectors → Add custom connector. In Claude Code:
  `claude mcp add --transport http oak https://diagrams.example.com/mcp` and then `/mcp` to sign in.
- **ChatGPT** (on the web): chatgpt.com/plugins → **+** button → add your own MCP server, with OAuth authentication.
- **Gemini** (personal account, on the web): Settings → Connected apps → Add a custom app. For now Google gives it
  only in English, to people over 18 in the United States and with activity history on.
- **Codex**: `codex mcp add oak --url https://diagrams.example.com/mcp` and `codex mcp login oak`.
- **Gemini CLI**: `gemini mcp add --transport http oak https://diagrams.example.com/mcp` and `/mcp auth oak`.

**Permission.** OAuth 2.1 with PKCE (S256). The app introduces itself with a document on its own site (Client ID
Metadata Document) or registers (`/oauth/register`). A registration accepts up to 8 redirect addresses of 300
characters; the ones Oak does not take (those that are not HTTPS or of this computer) are left out. A registered app
that nobody authorizes is deleted after a day, and one that no account has, after 90 days; to connect it later it has
to register again. The editor asks at `#/a/<request>`: who asks, what it will be able to do, for which account.
Access lasts 1 hour and renewal 60 days from the last use; each renewal token is exchanged only once. If it is
repeated within a minute (the answer was lost, or two tabs asked at once), the app gets the same tokens, never new
ones; if it is repeated later and nobody used those tokens, the answer was lost: they are cancelled and it gets new
ones. If someone already used them, a copy is in other hands and the permission is closed for everyone. The database
keeps only hashes. The app appears in **Tokens**. When you delete it there, or when the permission closes in any other
way, it is cut at once: its waiting and running requests stop, and when the deletion answers it writes nothing more.
What it had already saved stays. If an app asks for permission the wrong way, Oak shows a page with the reason; it
sends the browser back to the app only when that person already has it connected. With Google on, a guest has to sign
in with Google first.

**Tools.** Only those of the account (list, read, create, edit, comment, view, versions), the guide, the catalogs and
validation. None reads files, runs code or reaches a database. Deleting and sharing are done by the person: if the app
cannot ask them, it gives the link to do it by hand.

**Limits.** Each request runs in a separate process (`MCP_WORKERS` at a time, 30 s at most, 1 MB of body) and the
process closes after 5 minutes without use. The server checks the memory of the working process every 0.2 s: if it
passes `MCP_WORKER_MEMORY_MB`, the server closes it, the app gets the reason and the next request uses a new one.
Between two checks it can go a bit over: leave margin on the machine. A drawing of more than 5000 pieces (boxes,
lines, columns…; in a document, per page) is refused before it is drawn. Per minute: 120 requests per person and 1200
per IP address. Cloud apps come from their company's addresses, which is why the limit per IP is high. An IPv6 /64
network counts as one address. There can be 20,000 registered apps without authorization (300 per address, 2000 per
IPv6 /48 network) and 5000 permissions waiting for an answer (150 per address, 500 per /48): at the cap new ones are
refused, and nobody loses theirs. The address of whoever registers an app is only in memory. Each account has 30 s of
process per minute: when they are spent, the app gets the reason and the seconds it must wait. Accounts that used
more than 10 s in the last minute always leave one process free for the others (with `MCP_WORKERS` of 2 or more), and
in the queue whoever used less goes first. If all processes have been busy for more than 10 s and someone waits, the
oldest request is cut. The processes run with low priority, so that the editor answers first. A text can have up to
150,000 characters and 50,000 per line, and a whole request up to 300,000 characters and 80,000 values: anything
beyond that is refused without taking a process. When importing Mermaid, D2 or Structurizr, reading stops on reaching
5000 pieces, 200 levels (50 in Structurizr) or when the text repeats its own classes or constants too much. In the
local editor and in the terminal the limit is 200,000 pieces. The proxy must not cut a request before 70 seconds.

**Saved versions** (also in the editor). A document takes 20 versions saved by people; those of all the documents of
an account take at most 200 MB (20 MB if it is a guest's) and count for the owner; what other people save takes at
most a quarter. Each account saves up to 20 per minute. With 20 versions, **Versions** says which one is the oldest and
replaces it only if the person accepts (the API answers 409 with `replaces`, and the request is repeated with those ids
in `replace`); an editor replaces only their own, and an app none. Without space, Oak saves no other one and deletes
none: it says why, and the person deletes the ones they do not need. The owner or an admin of the team space deletes
any; an editor, only the ones they saved; an app, none. If nothing changed, no other one is saved. Automatic versions
do not count: the 48 newest are kept and, of the earlier ones, the last of each day; after 90 days the last of each
week, and after a year the last of each month.

Half-done permissions (10 minutes) and codes (1 minute) are in memory: after a restart, the person connects again.
Apps already connected stay.

An image weighs at most 96 KB, which is what clients accept. If to fit it gets so small that it cannot be read, the
answer says so, and `cloud_look` shows a part up close with `part` (box ids). Parts always come out in color, also with
the `print` theme.

Images are made without a browser, with [Lato](https://www.latofonts.com) and
[Cascadia Mono](https://github.com/microsoft/cascadia-code) (SIL Open Font License 1.1, text in `assets/fonts/`) and
[resvg](https://github.com/linebender/resvg) (MPL-2.0).

## Cloud

```bash
docker compose -f cloud/docker-compose.yml up -d --build
```

It starts Postgres, the app on `127.0.0.1:4900` and the backups (see [Publish on the web](#publish-on-the-web)). The
`open-arch-kit-cloud` image is built from the repo root (`docker build -t open-arch-kit-cloud -f cloud/Dockerfile .`):
it builds the panel and runs the server with Bun as the `bun` user. Each browser draws and exports; the server only
draws for the internet apps. Without `DATABASE_URL` it uses PGlite in `/data` (mount a volume there).

| Variable | Use |
| --- | --- |
| `OAK_MODE` | `local` (default) or `cloud`. In the cloud there are guests (their documents expire after 7 days) and Google. |
| `DATABASE_URL` | Postgres (`postgres://user:password@host:5432/database`). Without it, PGlite in `OAK_DATA_DIR` is used. |
| `OAK_DATA_DIR` | PGlite folder; default `./.open-arch-kit-data`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Turn on "Continue with Google" (only in `cloud`). Authorized redirect URI: `<PUBLIC_URL>/api/cloud/auth/google/callback`. |
| `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`, `SECRETS_KEY` | Turn on "Send to Notion" (only in `cloud`); all three or none. `SECRETS_KEY` is 32 bytes in base64 (`openssl rand -base64 32`) and encrypts the saved permissions: if it changes, each person connects again. Redirect URI: `<PUBLIC_URL>/api/cloud/connections/notion/callback`. |
| `PUBLIC_URL` | Public origin (`https://diagrams.example.com`). Used in the Google redirect, in shared links and to mark the cookie as `Secure`. Without it, the origin of the request is used. |
| `PORT` | Port; default 4900. |
| `HOST` | Interface; default `127.0.0.1` in local and `0.0.0.0` in cloud. |
| `OAK_WEB_DIR` | Built panel to serve; default `dist/web` of the root. |
| `OAK_PACKAGES_DIR` | Folder of the official `.oakpack` files; default `cloud/packages`. Their new versions are loaded at startup as `oak/<name>`. |
| `OAK_REVIEWERS` | Account ids that see and decide the list of package reports, comma separated; empty: nobody, and then a package that reports hide does not come back (the server says so at startup). |
| `PACKAGE_REPORTS_TO_HIDE` | Reports from accounts older than a day that hide a package; default 3. |
| `POSTHOG_KEY`, `POSTHOG_HOST` | Project token of PostHog, to count without cookies that the login screen opened, guests, new accounts and new diagrams (only in `cloud`). It never gets names, contents or addresses. Without the token nothing is sent. Host by default: `https://eu.i.posthog.com`. |
| `TRUST_PROXY` | Fastify's `trustProxy`: `true`, a number of hops or a list of networks (`loopback, 10.0.0.0/8`). Off by default: `X-Forwarded-*` is ignored. Turn it on only behind your proxy, and preferably with the number of hops or the proxy's network rather than `true`: with `true` the IP is the first of `X-Forwarded-For`, which the client sends, and the limits per IP can be skipped. If there is a proxy in front and it stays off, all people count as one address and share the limits. |
| `CLIENT_IP_HEADER` | Header with the visitor's IP that the CDN in front writes (`cf-connecting-ip` with Cloudflare). It counts only with `TRUST_PROXY`. Use it only if the server cannot be reached without going through the CDN. |
| `MCP_WORKERS` | Requests from internet apps that are drawn at the same time (0 to 16). Default 0: off, `/mcp` does not exist. To turn it on, 2 or more. |
| `MCP_WORKER_MEMORY_MB` | Maximum memory of each of those processes, in MB (256 or more). Default 768. |
| `MAX_PEOPLE_PER_DOC` | Connections at the same time on one diagram. Default 200. |

With Google in cloud mode, `PUBLIC_URL` is required unless `HOST` is loopback (local tests).

There is no `SESSION_SECRET`: the `oak_session` cookie (httpOnly, SameSite=Lax) carries a random token; the `sessions`
table keeps only its sha256. Changes with the cookie (POST/PATCH/DELETE on `/api/cloud` and the WebSocket) must come
from the same origin or from `PUBLIC_URL` (403 if the `Origin` is another); with `Authorization: Bearer` the origin is
not checked.

The tables are created by themselves at startup (`src/db/ddl.ts`, the same as `src/db/schema.ts`), with PGlite and with
Postgres; the `ALTER`/`UPDATE` at the end bring an earlier database up to date and do nothing afterwards. Every hour it
deletes expired documents (with their history), expired sessions, guests without a session or documents, package uses
from earlier days (they are already in the count) and old automatic versions (all manual ones stay, the 48 newest
automatic ones and, of the earlier ones, the last of each day; after 90 days the last of each week and of each month,
and after 365 days the last of each month). `GET /docs/:id/versions` returns `limit` at a time
(default 100, maximum 200); `?before=<id>` continues with the earlier ones.

### Access and limits

- A link gives its role while it exists and has not expired: when it is deleted or expires, the session loses access
  and its WebSocket closes (1008). The same on sign-out or when a token is revoked.
- `comment` role: the room accepts its changes only if they touch nothing outside the diagram's `comments`; the rest
  are discarded. `view` changes nothing.
- Only the guest who created a document can keep it (`claim`) after signing in with Google.
- Awareness: each `clientID` belongs to the socket that used it first; the server sets `user.id` and `user.name` from
  the session (only personal tokens, and everyone in local mode, can present themselves as `agent` or `link`).
- A person can have 20 connections open on one diagram, and each session opens up to 240 a minute.
- WebSocket: messages up to 4 MiB, 200 messages/s and 1 MiB/s per socket (1008 if exceeded), documents up to
  10 MiB (1009: the editor stops, keeps the copy in the browser and sends it again when the document is smaller). REST, per IP and minute: 10 guest sign-ins, 30 new documents, 30 links opened (429). A guest can have
  up to 20 documents.
- Packages: what a person cannot see answers 404, never 403. Per IP and minute: 600 reads, 10 versions published,
  30 reports and 120 of everything else. Per account: 20 new packages a day (3 in the first week), 100 versions per
  package, and 100 MB for the text of all the versions of all its packages. A package hidden by a review counts, and one
  that its author deleted does not (its texts are gone). An account over it reads, changes and deletes, but adds nothing.
- A package "With a link" opens only with its key: `/#/p/<owner>/<name>?key=<key>`. The key stays behind the `#`, which
  no server gets; the panel sends it in the header `x-oak-package-key`, and `?key=` in an address of the API does
  nothing. Without it the answer is the 404 of a package that does not exist. The author sees the link and can make
  another one, which ends the one of before. A favourite made with the key opens the package while that key is good.
- A diagram with a copy of such a package never has the key in it, as the diagram is shared with other people. The copy
  works for everybody; only the author and who keeps the package as a favourite see that there is a newer version.
- Whoever publishes chooses their account name once. That name and the name of a deleted package are not used again:
  there are files that point to them.
- A reviewer can block and unblock an author. After unblocking, their packages stay hidden until "Keep visible" is
  chosen on each one.
- Per account: 100 personal tokens, and 30 new ones per IP and minute. The apps that the person let in do not count, and
  no token is deleted to make room.
- `DELETE /me` deletes a Google account: its own diagrams, sessions, tokens, connections and the packages that are not
  public. Its diagrams in a team space pass to another admin; if it is the only admin of a space with more people, 409.

- A diagram takes 200 connections at a time (`MAX_PEOPLE_PER_DOC`); the next one has its WebSocket closed (1013), and
  the editor says so and tries again by itself.

With up to 4 people, each change goes to the others at once. With more, the first goes at once and those that follow
within a short window (3 ms per person, 50 ms at most) go together in one message. A slow connection, with more than
1 MiB undelivered, gets nothing more until it catches up.

Pointers go on their own channel of the same WebSocket (message 4, about 14 bytes per sample) and do not go through
awareness. Each person receives only those near what they see: at full rate inside their view, every 200 ms around it
and none farther away. The editor plays them back a few milliseconds late so that the movement looks even.

Rooms stay in memory 30 s after the last peer leaves, so that a reload or the connector's next pass does not load them
again. Changes are saved in batches (every 250 ms or 50 changes) and `updated_at` is written at most every 30 s.

When the database does not answer, the changes stay in memory, the server tries again and the editor does not say
"saved". Above 64 MB of unsaved changes the connections close (1012) and each browser keeps its copy.

## Publish on the web

1. A server with Docker and a domain (`diagrams.example.com`) that points to it.
2. Settings: `cp cloud/deploy/env.example cloud/.env` and fill in `PUBLIC_URL`, `OAK_DOMAIN`, `POSTGRES_PASSWORD` and
   Google. `cloud/.env` is in `.gitignore`. Change `POSTGRES_PASSWORD` before the first start: Postgres sets it when it
   creates its volume.
3. Start with HTTPS: `docker compose -f cloud/docker-compose.yml --profile tls up -d --build`. The `tls` profile adds
   Caddy (`cloud/deploy/Caddyfile`) on ports 80 and 443: it requests and renews the certificate and passes the `/sync`
   WebSockets. With `TRUST_PROXY=uniquelocal` the app believes the IP in `X-Forwarded-For` only if it comes from the
   Docker network.
4. Test: `cd cloud && node --import tsx scripts/deploy-check.ts --url https://diagrams.example.com`. It signs in as a
   guest, creates a document, edits it from two live connections and downloads its text. With
   `--restart "docker compose -f docker-compose.yml restart app"` it also checks that the document is still there after
   a restart.

Another proxy (nginx) on the same machine: keep `OAK_BIND=127.0.0.1` and forward with the WebSocket headers.

```nginx
location / {
  proxy_pass http://127.0.0.1:4900;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 1h;
  client_max_body_size 20m;
}
```

### Update without losing changes

- **Stop the old server first, then start the new one.** Two servers on the same database lose nothing, but people on
  one see the changes of the other late. This matters most the first time you leave a version older than this one,
  because it numbers the changes in its own way. `docker compose up -d --build app` already does it in this order; with
  a platform that starts the new one before it stops the old one, turn that off.
- Give it 10 s or more to stop (`stop_grace_period`, 20 s in the compose file): it saves what is left before it goes.
- `GET /api/cloud/ready` says 200 when the database answers and 503 when it does not. Use it to know when a new server
  can take people. The check of the image looks only at `/api/cloud/config`: a server that waits for its database still
  holds the changes of the people, so it must not be restarted for that.

### Sign in with Google

1. At https://console.cloud.google.com create a project (or use one).
2. **APIs & Services → OAuth consent screen**: type *External*, app name, support email and the scopes `openid`,
   `email` and `profile`. While it is in *Testing*, only the test users you add can sign in; publish it to open it to
   everyone.
3. **Credentials → Create credentials → OAuth client ID**, type *Web application*.
   - Authorized JavaScript origins: `https://diagrams.example.com` (your `PUBLIC_URL`).
   - Authorized redirect URI: `https://diagrams.example.com/api/cloud/auth/google/callback`
     (`PUBLIC_URL` + `/api/cloud/auth/google/callback`, the same letter for letter).
4. Copy the ID and the secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `cloud/.env` and restart the app
   (`docker compose -f cloud/docker-compose.yml up -d app`).
5. Test: "Continue with Google" must take you to Google and back to `/` with your name. If Google says
   `redirect_uri_mismatch`, the URI of step 3 is not equal to `PUBLIC_URL` + `/api/cloud/auth/google/callback`.

### Backups

The `backup` service runs `cloud/deploy/pg-backup.sh`: a `pg_dump` every `BACKUP_EVERY_HOURS` (24) in the `backups`
volume (or in the `BACKUP_DIR` folder), and it deletes those older than `BACKUP_KEEP_DAYS` (14) days. If it fails, it
retries after 5 minutes. Copy that folder off the server (for example with `rclone` or `restic`) to have a backup that
survives the disk.

```bash
C="docker compose -f cloud/docker-compose.yml"
$C exec backup sh /deploy/pg-backup.sh once                 # one backup now
$C exec backup sh /deploy/pg-backup.sh list                 # backups, newest first
$C exec backup sh /deploy/pg-backup.sh verify <file.dump>   # loads it into a separate database, counts rows, drops it
```

Restore (replaces the whole database with the backup):

```bash
$C stop app
$C exec backup sh /deploy/pg-backup.sh restore <file.dump>
$C start app
```

In Git Bash (Windows) run `export MSYS_NO_PATHCONV=1` first. Without it, Git Bash changes `/deploy/pg-backup.sh`
to `C:/Program Files/Git/deploy/pg-backup.sh` and the command fails with `cannot open`. On Linux it is not needed.

## Development

```bash
cd cloud
npx tsc --noEmit     # types (TypeScript 7, decorators without metadata: dependencies use explicit @Inject)
npm test                 # tests on a real Postgres (Docker) and real y-websocket clients
npm run test:bun         # the same ones on Bun, which is what the production image uses (needs Bun 1.5)
npm run test:no-docker   # the same ones with PGlite in memory, without those that only work on Postgres
```

`npm test` starts by itself a `postgres:18.7-alpine` container with Testcontainers, runs the whole suite and stops it
at the end. Each test database is a new schema of that Postgres, which is deleted on close. It needs Docker running
(if not, it fails with a message). If `OAK_TEST_DATABASE_URL` is already set, it uses that Postgres and starts nothing.

Postgres 18: the image keeps the data in `/var/lib/postgresql/18/docker`, so `docker-compose.yml` mounts the volume at
`/var/lib/postgresql` (no longer at `.../data`). A Postgres 17 volume does not work: run `pg_dump` and restore.

Structure: `src/app.ts` (startup), `src/auth` (session, personal tokens, Google), `src/docs` (documents, roles,
versions, links, cleanup), `src/packages` (community packages, versions, likes, favorites, reports and review),
`src/sync` (Yjs rooms, persistence, WebSocket), `src/db` (Drizzle schema), `src/panel-static.ts` (the built panel).

The engine that reads and draws `.oak` lives in [oak-format](https://github.com/CTroncoso11/oak-format). To change it,
from a checkout of that repository run `npm run engine:watch -- ../open-arch-kit` and restart the server.
