import { watch, type FSWatcher } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { htmlToPng } from './browser.js';
import { SqlDialectSchema } from './convert/to-sql/dialects.js';
import { introspectDatabase, maskUrl } from './db-introspect.js';
import { databaseName, diagramText } from './discover/describe-db.js';
import {
  AgentCommentsBodySchema,
  AgentEditBodySchema,
  AgentShotBodySchema,
  discoveryFile,
  PanelReportSchema,
  highlightHtml,
  removeDiscovery,
  writeDiscovery,
  type AgentCommentsResult,
  type AgentEditResult,
  type AgentShotInfo,
  type ChangeEvent,
  type LiveInfo,
  type PanelEntry,
  type PanelState,
} from './canvas.js';
import { findElement, toJson, type CanvasOp, type JsonValue } from './canvas-ops.js';
import { listComments } from './comments.js';
import { diagramOf, drawSource, guarded, load, sheetOf } from './draw-source.js';
import { HttpError, SpecError } from 'oak-format/engine/failure.js';
import { isGoneRoute } from './gone-routes.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { LONGEST_TIMEOUT_S } from './cli-args.js';
import { agentRoutes } from './live-agent.js';
import { FileLocks, assertDiagramText, listFiles, listedEntry, readExisting, readIfExists, type LiveFile } from './live-files.js';
import { SKIP, inside, isErrno, json, readBody, send, sendFailure, servedFile, type Route, type Routes } from './live-http.js';
import { isLoopbackAddress, LAN_PARAM, localGuard, sendRefusal } from './http-guard.js';
import { insideRoot } from './live-source.js';
import { panelBuild, serveStatic } from './live-static.js';
import { templateRoutes } from './live-templates.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import { ownLang } from 'oak-format/engine/i18n/own-lang.js';
import { liveGuardTexts } from './i18n/live-guard.js';
import { requestLang, speakIn } from './i18n/request-lang.js';
import { AGENT_ID, setAgentClientName } from './agent-identity.js';
import { PRESENCE_SWEEP_MS, PresenceBodySchema, PresenceHub, gestureMessage } from './live-presence.js';
import { GestureMessageSchema, type GestureMessage } from './gesture.js';
import { lanAddresses } from './net.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { checkPages, isPagesInput, renderPagesHtml } from './live-pages.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { useLayoutWorker } from 'oak-format/engine/platform/node-elk.js';
import { agentPreview, playFrames } from './mcp/agent-preview.js';
import { svgBoxes, type BoxesProvider } from './mcp/boxes.js';
import { loadDoc } from './doc-text.js';
import { Refused } from './mcp/refused.js';
import { EDITABLE_FORMATS, lineCount, runOps, writeAtomic, type OpsOutcome } from './mcp/document.js';
import { formatError } from 'oak-format/engine/names.js';
import { SourceError, formatOf } from './source.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export interface LiveServer {
  url: string;
  lanUrls: string[];
  dir: string;
  close: () => Promise<void>;
}

interface LiveOptions {
  dir: string;
  port?: number;
  host?: string;
  /** Where to announce the server for other processes (MCP); false to skip. Default: discoveryFile(). */
  discovery?: string | false;
}

const SourceBody = z.object({ file: z.string().min(1), text: z.string() });
const SaveBody = SourceBody.extend({
  create: z.boolean().optional(),
  /** The text the panel loaded: the save is refused with 409 when the file on disk is no longer that text. */
  base: z.string().optional(),
  /** The tab that saves: the change event of this write carries it, so that tab knows the file holds its own text. */
  client: z.string().optional(),
});

/**
 * A change as the panel reads it: `entries` are the files list entries of the changed paths (a path without one left
 * the list), so the panel updates its list without asking for it again; `client` is the tab whose save this is.
 */
type FileChange = ChangeEvent & { client?: string; entries: LiveFile[] };

const entriesOf = (rel: string, text: string | undefined): LiveFile[] => {
  const entry = listedEntry(rel, text);
  return entry ? [entry] : [];
};
const DiscoverDbBody = z.object({
  url: z.string().min(1).optional(),
  sqlitePath: z.string().min(1).optional(),
  dialect: SqlDialectSchema.optional(),
  schemas: z.array(z.string()).optional(),
  tables: z.array(z.string()).optional(),
  full: z.boolean().optional(),
  /** How long to wait for the database in all. */
  timeoutSeconds: z.number().min(1).max(LONGEST_TIMEOUT_S).optional(),
});

const SHOT_SCALE = 2;
/** Boxes of a page as the panel renders it (files mode, editor on), read back from its SVG. */
const fileBoxes =
  (root: string, abs: string): BoxesProvider =>
  async (file, page) =>
    svgBoxes((await diagramOf(insideRoot(root)(abs), abs, file, page, true)).rendered.svg);

/** The same change with what the agent reads in English: why nothing changed, and the extra lines. */
async function forAgent(out: OpsOutcome, hasChanged: boolean, edit: () => Promise<OpsOutcome>): Promise<OpsOutcome> {
  const { summary, detail } = await speakIn('en', edit);
  return { ...out, ...(hasChanged ? {} : { summary }), ...(detail === undefined ? {} : { detail }) };
}

/** Runs canvas ops and commands on a .json/.oak source: the new text, validated like a render (errors carry lines), and what they touched. */
async function editSource(root: string, abs: string, text: string, ops: readonly CanvasOp[]): Promise<OpsOutcome> {
  const format = formatOf(abs);
  if (!format) throw new HttpError(400, serverTexts().live.unknownFormat(basename(abs)));
  let outcome: OpsOutcome;
  try {
    outcome = await runOps(loadDoc(text, abs, format), ops, fileBoxes(root, abs));
  } catch (err) {
    if (err instanceof SourceError) throw new SpecError(err.diagnostics);
    if (err instanceof Refused) throw err;
    throw new HttpError(400, formatError(err));
  }
  await guarded(abs, outcome.text, async (d) => {
    if (isPagesInput(d)) await checkPages(d, insideRoot(root)(abs));
    else {
      checkDiagram(d);
      await renderDiagram(parseDiagram(d));
    }
  });
  return outcome;
}

const selectedElements = (data: JsonValue, ids: readonly string[]): { id: string; element: JsonValue | null }[] => ids.map((id) => ({ id, element: findElement(data, id) ?? null }));

const loadJson = (abs: string, text: string): JsonValue => toJson(load(abs, text).data);

const pngSize = (png: Buffer): { width: number; height: number } => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

async function shotSource(root: string, abs: string, text: string, ids: readonly string[], crop: boolean, page: string | null | undefined): Promise<Buffer> {
  const { spec, rendered } = await sheetOf({ file: abs, text, ...(page === null || page === undefined ? {} : { page }) }, insideRoot(root)(abs), false);
  const html = diagramPageHtml(spec, rendered);
  const dir = await mkdtemp(join(tmpdir(), 'open-arch-kit-shot-'));
  try {
    return await htmlToPng(highlightHtml(html, ids, crop), join(dir, 'shot.png'), { selector: crop ? '#oak-crop' : '.oak-sheet', scale: SHOT_SCALE });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Runs a route; a failure becomes the JSON error the panel reads. */
export function runRoute(route: Route, req: IncomingMessage, res: ServerResponse, url: URL): void {
  speakIn(requestLang(req), () =>
    route(req, res, url).catch((err: unknown) => {
      if (res.headersSent) res.destroy();
      else sendFailure(res, err);
    }),
  );
}

export async function startLive(opts: LiveOptions): Promise<LiveServer> {
  const root = resolve(opts.dir);
  const clients = new Set<ServerResponse>();
  /** The tab of each event stream that said which it is. */
  const streamClient = new Map<ServerResponse, string>();
  const panels = new Map<string, PanelEntry>();
  const agentEcho = new Map<string, string>();
  /** The last text each tab saved per file, to tag the change event of that save with the tab. */
  const panelEcho = new Map<string, { text: string; client: string }>();
  let lastActive: string | undefined;
  /** The language of the last tab heard from: what the agent and the file watcher show in the editor is said in it. */
  let editorLang: Lang = 'es';
  let selfUrl = '';
  const shared = opts.host === '0.0.0.0' || opts.host === '::';
  const guard = localGuard(shared);
  const locks = new FileLocks();
  const fileParam = (url: URL): string => {
    const rel = url.searchParams.get('file');
    if (!rel) throw new HttpError(400, serverTexts().live.missingFileParam);
    return servedFile(root, rel);
  };
  const writeAll = (payload: string): void => {
    for (const c of clients) c.write(payload);
  };
  const broadcast = (event: FileChange): void => writeAll(`data: ${JSON.stringify(event)}\n\n`);
  const presence = new PresenceHub(writeAll);
  const sweeper = setInterval(() => presence.sweep(), PRESENCE_SWEEP_MS);
  sweeper.unref();
  const activePanel = (): PanelEntry | undefined => (lastActive === undefined ? undefined : panels.get(lastActive));
  const forget = (clientId: string): void => {
    panels.delete(clientId);
    if (lastActive === clientId) lastActive = [...panels.keys()].at(-1);
  };
  /** Sends a gesture frame to every tab that shows `message.file`, but its author. */
  const relayGesture = (message: GestureMessage): void => {
    const payload = gestureMessage(message);
    for (const [stream, client] of streamClient) {
      if (client !== message.clientId && presence.fileOf(client) === message.file) stream.write(payload);
    }
  };
  const relOf = (abs: string): string => relative(root, abs).split(sep).join('/');
  const targetFile = (file: string | undefined): { abs: string; rel: string } => {
    const rel = file ?? activePanel()?.file;
    if (!rel) throw new HttpError(409, serverTexts().live.noOpenFile);
    const abs = servedFile(root, rel);
    return { abs, rel: relOf(abs) };
  };

  const agentEdit = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = AgentEditBodySchema.parse(await readBody(req));
    if (body.client !== undefined) setAgentClientName(body.client);
    const { abs, rel } = targetFile(body.file);
    const { before, next, outcome, preview } = await locks.run(abs, async () => {
      const text = await readExisting(abs);
      assertDiagramText(abs, text);
      const edit = (): Promise<OpsOutcome> => editSource(root, abs, text, body.ops);
      // What it writes and the summary are for the person; a refusal is for the agent, which reads English.
      const done = await speakIn(editorLang, edit).then(
        (out) => (editorLang !== 'en' && (out.text === text || out.detail !== undefined) ? forAgent(out, out.text !== text, edit) : out),
        () => speakIn('en', edit),
      );
      const shown = done.text === text ? undefined : await agentPreview(loadJson(abs, text), loadJson(abs, done.text), done.page, done.touched, fileBoxes(root, abs));
      if (shown) await playFrames(shown.frames, (frame) => relayGesture({ clientId: AGENT_ID, file: rel, frame }));
      if (done.text !== text) {
        agentEcho.set(rel, done.text);
        await writeAtomic(abs, done.text);
      }
      return { before: text, next: done.text, outcome: done, preview: shown };
    });
    const summary = body.summary ?? outcome.summary;
    const changed = next !== before;
    if (changed) {
      broadcast({ files: [rel], by: 'agent', summary, entries: entriesOf(rel, next) });
      const panel = activePanel();
      const page = outcome.page ?? (panel?.file === rel ? panel.page : null) ?? null;
      speakIn(editorLang, () => presence.agentEdit(rel, { page, selection: outcome.touched, cursor: preview?.cursor ?? null }));
    }
    const out: AgentEditResult = { file: rel, summary, done: outcome.done, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }), changed, lines: { before: lineCount(before), after: lineCount(next) } };
    json(res, 200, out);
  };

  const routes: Routes = {
    ...templateRoutes(root),
    ...agentRoutes({ root, targetFile, emit: writeAll }),
    'POST /api/discover-db': async (req, res) => {
      if (!isLoopbackAddress(req.socket.remoteAddress)) throw new HttpError(403, liveGuardTexts().databaseFromHere);
      const { timeoutSeconds, ...body } = DiscoverDbBody.parse(await readBody(req));
      const name = databaseName(body);
      try {
        const result = await introspectDatabase(body, { name, ...(timeoutSeconds !== undefined && { timeoutMs: timeoutSeconds * 1000 }) });
        json(res, 200, { text: diagramText({ ...result.diagram, ...ownLang() }), name, dialect: result.dialect, warnings: result.warnings });
      } catch (err) {
        throw new HttpError(400, maskUrl(formatError(err)));
      }
    },
    'GET /api/build': async (_req, res) => json(res, 200, { build: await panelBuild() }),
    'GET /api/files': async (_req, res) => json(res, 200, { dir: root, files: await listFiles(root) }),
    'GET /api/source': async (_req, res, url) => send(res, 200, 'text/plain', await readExisting(fileParam(url))),
    'PUT /api/source': async (req, res) => {
      const body = SaveBody.parse(await readBody(req));
      const format = formatOf(body.file);
      if (!format || !EDITABLE_FORMATS.has(format)) throw new HttpError(400, serverTexts().live.onlyOakOrJson);
      const abs = servedFile(root, body.file);
      await locks.run(abs, async () => {
        const disk = await readIfExists(abs);
        if (disk !== undefined && body.create) throw new HttpError(409, serverTexts().live.alreadyExists(body.file));
        if (disk !== undefined) assertDiagramText(abs, disk);
        if (body.base !== undefined && disk !== body.base) throw new HttpError(409, serverTexts().live.changedOnDisk(body.file));
        if (body.client) panelEcho.set(relOf(abs), { text: body.text, client: body.client });
        try {
          if (body.create) await writeFile(abs, body.text, { encoding: 'utf8', flag: 'wx' });
          else await writeAtomic(abs, body.text);
        } catch (err) {
          if (isErrno(err, 'EEXIST')) throw new HttpError(409, serverTexts().live.alreadyExists(body.file));
          throw err;
        }
      });
      json(res, 200, { ok: true });
    },
    'GET /api/render': async (_req, res, url) => {
      const abs = fileParam(url);
      const text = await readFile(abs, 'utf8');
      const refs = insideRoot(root);
      const html = await guarded(abs, text, async (data) => (isPagesInput(data) ? renderPagesHtml(data, refs(abs)) : (await drawSource({ file: abs, text }, refs(abs))).html));
      send(res, 200, 'text/html', html);
    },
    'GET /api/events': async (req, res, url) => {
      const client = url.searchParams.get('client');
      editorLang = requestLang(req);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 1000\n\n');
      clients.add(res);
      if (client) {
        streamClient.set(res, client);
        presence.connect(client);
      }
      const present = presence.snapshot();
      if (present) res.write(present);
      req.on('close', () => {
        clients.delete(res);
        streamClient.delete(res);
        if (!client) return;
        forget(client);
        presence.disconnect(client);
      });
    },
    'POST /api/presence': async (req, res) => {
      presence.update(PresenceBodySchema.parse(await readBody(req)));
      json(res, 200, { ok: true });
    },
    'POST /api/gesture': async (req, res) => {
      relayGesture(GestureMessageSchema.parse(await readBody(req)));
      json(res, 200, { ok: true });
    },
    'PUT /api/panel': async (req, res) => {
      const report = PanelReportSchema.parse(await readBody(req));
      panels.delete(report.clientId);
      panels.set(report.clientId, { ...report, at: new Date().toISOString() });
      lastActive = report.clientId;
      editorLang = requestLang(req);
      json(res, 200, { ok: true });
    },
    'GET /api/panel': async (_req, res) => {
      const panel = activePanel() ?? null;
      const state: PanelState = { url: selfUrl, dir: root, pid: process.pid, panel, panels: panels.size, files: await listFiles(root), elements: [], comments: [] };
      if (panel?.file) {
        try {
          const abs = inside(root, panel.file);
          const data = loadJson(abs, await readFile(abs, 'utf8'));
          state.elements = selectedElements(data, panel.selection);
          state.comments = listComments(data);
        } catch (err) {
          state.problem = formatError(err);
        }
      }
      json(res, 200, state);
    },
    'POST /api/agent/edit': async (req, res) => {
      try {
        await agentEdit(req, res);
      } catch (err) {
        if (!(err instanceof Refused)) throw err;
        json(res, 400, { error: err.message, instead: err.instead });
      }
    },
    'POST /api/agent/comments': async (req, res) => {
      const body = AgentCommentsBodySchema.parse(await readBody(req));
      const { abs, rel } = targetFile(body.file);
      const out: AgentCommentsResult = { file: rel, comments: listComments(loadJson(abs, await readExisting(abs))) };
      json(res, 200, out);
    },
    'POST /api/agent/screenshot': async (req, res) => {
      const body = AgentShotBodySchema.parse(await readBody(req));
      const { abs, rel } = targetFile(body.file);
      const panel = activePanel();
      const selection = panel?.file === rel ? panel.selection : [];
      if (body.selectionOnly && selection.length === 0) throw new HttpError(409, serverTexts().live.nothingSelected(rel));
      const png = await shotSource(root, abs, await readExisting(abs), selection, body.selectionOnly ?? false, panel?.file === rel ? panel.page : undefined);
      const info: AgentShotInfo = { file: rel, selection, ...pngSize(png) };
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-oak-shot': encodeURIComponent(JSON.stringify(info)) });
      res.end(png);
    },
  };

  const server: Server = createServer((req, res) => {
    const target = `http://localhost${req.url ?? '/'}`;
    if (!URL.canParse(target)) return send(res, 400, 'text/plain', '');
    const url = new URL(target);
    const method = req.method ?? 'GET';
    const route =
      routes[`${method} ${url.pathname}`] ??
      (method === 'GET' && !url.pathname.startsWith('/api/') ? ((q, r) => serveStatic(q, r, url.pathname)) satisfies Route : undefined);
    const lang = requestLang(req);
    const refused = speakIn(lang, () => guard.check(req, url, route !== undefined));
    if (refused) return sendRefusal(res, refused);
    if (isGoneRoute(url.pathname)) return json(res, 410, { error: speakIn(lang, () => panelTexts().preview.newVersion) });
    if (!route) return send(res, 404, 'text/plain', speakIn(lang, () => serverTexts().live.notFound));
    runRoute(route, req, res, url);
  });

  let timer: NodeJS.Timeout | undefined;
  const changed = new Set<string>();
  const watcher: FSWatcher = watch(root, { recursive: true }, (_event, name) => {
    if (!name || !formatOf(name.toString())) return;
    const rel = name.toString().split(sep).join('/');
    if (rel.split('/').some((part) => SKIP.has(part))) return;
    changed.add(rel);
    clearTimeout(timer);
    timer = setTimeout(() => void flush().catch((err: unknown) => console.error(formatError(err))), 150);
  });
  // The folder went away, or the system watches no more: the editor still opens and saves.
  watcher.on('error', (err) => console.error(formatError(err)));
  const flush = async (): Promise<void> => {
    const files = [...changed];
    changed.clear();
    const byClient = new Map<string | undefined, FileChange>();
    for (const rel of files) {
      const disk = await readFile(join(root, rel), 'utf8').catch(() => undefined);
      const echo = agentEcho.get(rel);
      if (echo !== undefined) {
        if (disk === echo) continue;
        agentEcho.delete(rel);
      }
      const own = panelEcho.get(rel);
      const client = own && own.text === disk ? own.client : undefined;
      if (own && client === undefined) panelEcho.delete(rel);
      const event = byClient.get(client) ?? { files: [], entries: [], ...(client === undefined ? {} : { client }) };
      event.files.push(rel);
      event.entries.push(...speakIn(editorLang, () => entriesOf(rel, disk)));
      byClient.set(client, event);
    }
    for (const event of byClient.values()) broadcast(event);
  };

  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(opts.port ?? 4800, opts.host ?? '127.0.0.1', () => ok());
  });
  const { port } = server.address() as AddressInfo;
  const releaseWorker = useLayoutWorker();
  selfUrl = `http://127.0.0.1:${port}/`;
  const discovery = opts.discovery ?? discoveryFile();
  const info: LiveInfo = { url: selfUrl, dir: root, pid: process.pid, startedAt: new Date().toISOString() };
  if (discovery) writeDiscovery(discovery, info);

  return {
    url: selfUrl,
    lanUrls: guard.lanKey === undefined ? [] : lanAddresses().map((ip) => `http://${ip}:${port}/?${LAN_PARAM}=${guard.lanKey}`),
    dir: root,
    close: async () => {
      if (discovery) removeDiscovery(discovery, info);
      clearTimeout(timer);
      clearInterval(sweeper);
      watcher.close();
      for (const c of clients) c.end();
      await new Promise<void>((ok) => server.close(() => ok()));
      releaseWorker();
    },
  };
}
