import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { PanelStateSchema, readDiscovery, type PanelState } from '../canvas.js';
import { cloudConfigFromEnv } from '../cloud-client.js';
import { attempt, backoff, isTransient, neverSent, OutsideFailure, promised, reasonOf } from '../effects.js';
import type { LiveServer } from '../live.js';
import { commentData } from './comment-data.js';
import { PanelRefusal } from './panel-refusal.js';
import { parseJsonText, type Data } from './result.js';

const PROBE_MS = 1500;
/** A capture of a big diagram opens a browser first. */
const ANSWER_MS = 90_000;
const ApiErrorSchema = z.object({ error: z.string(), errors: z.array(z.object({ path: z.string(), message: z.string().default(''), line: z.number().optional(), col: z.number().optional() })).default([]), instead: z.array(z.string()).default([]) });

/** The panel this MCP process started (live_preview), if any. */
export const session: { live?: LiveServer } = {};

function panelAt(url: string): Promise<PanelState | undefined> {
  const state = attempt(async (signal) => {
    const res = await fetch(new URL('api/panel', url), { signal });
    return res.ok ? PanelStateSchema.safeParse(await res.json()).data : undefined;
  });
  return promised(state.pipe(Effect.timeout(PROBE_MS), Effect.catch(() => Effect.succeed(undefined))));
}

/** A panel started by another process (CLI or another MCP) that still answers. */
export async function discoveredPanel(): Promise<{ url: string; dir: string } | undefined> {
  const info = readDiscovery();
  if (!info || !(await panelAt(info.url))) return undefined;
  return { url: info.url, dir: info.dir };
}

/** With an online editor, the panel of this computer is never used, even if one runs: the user looks at the other. */
async function panelUrl(): Promise<string> {
  const online = cloudConfigFromEnv(process.env);
  if (online) throw new Error(`The diagrams of the person are in ${online.url}, not in a local panel: use cloud_create_doc, cloud_read_doc and cloud_edit_doc. For a file of this computer, pass path (absolute path).`);
  if (session.live) return session.live.url;
  const found = await discoveredPanel();
  if (found) return found.url;
  throw new Error('No live panel is open. Call live_preview first with the folder of the diagrams, or pass path (absolute path) to work on the file without a panel.');
}

/** One try, with the answer whole: nothing is left to wait for outside the time limit. */
const askPanel = (url: string, path: string, init: RequestInit): Effect.Effect<Response, OutsideFailure> =>
  Effect.tryPromise({
    try: async (signal) => {
      const res = await fetch(new URL(path, url), { ...init, signal });
      return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers });
    },
    catch: (err) => new OutsideFailure({ message: `Could not reach the panel (${url}): ${reasonOf(err)}`, transient: isTransient(err), cause: err }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: ANSWER_MS,
      orElse: () => Effect.fail(new OutsideFailure({ message: `The panel (${url}) did not answer in ${ANSWER_MS / 1000} s.`, transient: false })),
    }),
  );

/**
 * GET (no body) or POST JSON to the live panel; a non-2xx answer becomes an Error with the server message. After a passing
 * failure it asks again, but a POST only when the panel never got it: nothing is changed twice.
 */
export async function panelCall(path: string, body?: Record<string, unknown>): Promise<Response> {
  const init: RequestInit = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const again = backoff((err: OutsideFailure) => err.transient && (body === undefined || neverSent(err)));
  const res = await promised(askPanel(await panelUrl(), path, init).pipe(Effect.retry(again)));
  if (res.ok) return res;
  const text = await res.text();
  const parsed = ApiErrorSchema.safeParse(parseJsonText(text));
  throw parsed.success ? new PanelRefusal(parsed.data.error, parsed.data.errors, parsed.data.instead) : new Error(text || res.statusText);
}

export async function panelState(): Promise<PanelState> {
  return PanelStateSchema.parse(await (await panelCall('api/panel')).json());
}

/** A selected element as the file has it. The panel gives none when it could not read the file. */
function selectedData(id: string, { elements }: PanelState): Data {
  const found = elements.find((item) => item.id === id);
  if (!found) return { id };
  return found.element === null || found.element === undefined ? { id, missing: true } : { id, element: found.element };
}

/** What the person sees. `missing` marks a selected element that is not in the file. */
export function panelData(state: PanelState): Data {
  const { panel, url, dir, problem, comments, files } = state;
  if (!panel) throw new Error(`The panel ${url} is running but no tab has it open: open it in the browser (live_preview).`);
  const { file, page, dirty, viewport, selection } = panel;
  return {
    url,
    dir,
    ...(file === null ? {} : { file }),
    ...(dirty ? { unsaved: true } : {}),
    ...(page ? { page } : {}),
    ...(viewport.zoom === undefined ? {} : { zoom: Math.round(viewport.zoom * 100) / 100 }),
    selection: selection.map((id) => selectedData(id, state)),
    ...(problem === undefined ? {} : { problem }),
    ...(file === null ? {} : { comments: comments.map(commentData) }),
    files: files.map(({ path, kind, format, valid }) => ({ file: path, kind, format, valid })),
  };
}
