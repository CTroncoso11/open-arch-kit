import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { PanelStateSchema, readDiscovery, type PanelState } from '../canvas.js';
import { cloudConfigFromEnv } from '../cloud-client.js';
import { describeComments } from '../comments.js';
import { attempt, backoff, isTransient, neverSent, OutsideFailure, promised, reasonOf } from '../effects.js';
import type { LiveServer } from '../live.js';
import { PanelRefusal } from './panel-refusal.js';
import { parseJsonText } from './result.js';

const PROBE_MS = 1500;
/** A capture of a big diagram opens a browser first. */
const ANSWER_MS = 90_000;
const ApiErrorSchema = z.object({ error: z.string(), errors: z.array(z.object({ path: z.string() })).default([]) });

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
  if (online) throw new Error(`Los diagramas de la persona están en ${online.url}, no en un panel local: usa cloud_create_doc, cloud_read_doc y cloud_edit_doc. Para un archivo de este equipo, pasa path (ruta absoluta).`);
  if (session.live) return session.live.url;
  const found = await discoveredPanel();
  if (found) return found.url;
  throw new Error('No hay panel en vivo abierto. Llama primero a live_preview con la carpeta de los diagramas, o pasa path (ruta absoluta) para trabajar sobre el archivo sin panel.');
}

/** One try, with the answer whole: nothing is left to wait for outside the time limit. */
const askPanel = (url: string, path: string, init: RequestInit): Effect.Effect<Response, OutsideFailure> =>
  Effect.tryPromise({
    try: async (signal) => {
      const res = await fetch(new URL(path, url), { ...init, signal });
      return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers });
    },
    catch: (err) => new OutsideFailure({ message: `No se pudo hablar con el panel (${url}): ${reasonOf(err)}`, transient: isTransient(err), cause: err }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: ANSWER_MS,
      orElse: () => Effect.fail(new OutsideFailure({ message: `El panel (${url}) no respondió en ${ANSWER_MS / 1000} s.`, transient: false })),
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
  throw parsed.success ? new PanelRefusal(parsed.data.error, parsed.data.errors) : new Error(text || res.statusText);
}

export async function panelState(): Promise<PanelState> {
  return PanelStateSchema.parse(await (await panelCall('api/panel')).json());
}

export function describePanel(state: PanelState): string {
  const panel = state.panel;
  if (!panel) throw new Error(`El panel ${state.url} está corriendo pero ninguna pestaña lo tiene abierto: ábrelo en el navegador (live_preview).`);
  const lines = [
    `Panel: ${state.url}`,
    `Carpeta: ${state.dir}`,
    `Archivo abierto: ${panel.file ?? '(ninguno)'}${panel.dirty ? ' · tiene cambios sin guardar en el panel' : ''}`,
  ];
  if (panel.page) lines.push(`Página abierta: ${panel.page}`);
  if (panel.viewport.zoom !== undefined) lines.push(`Zoom: ${Math.round(panel.viewport.zoom * 100)}%`);
  if (panel.selection.length === 0) lines.push('Selección: (nada)');
  else {
    lines.push(`Selección (${panel.selection.length}):`);
    for (const e of state.elements) lines.push(`- ${e.id}: ${e.element === null || e.element === undefined ? '(no está en el archivo)' : JSON.stringify(e.element)}`);
  }
  if (state.problem) lines.push(`Aviso: ${state.problem}`);
  if (panel.file) lines.push('', describeComments(state.comments));
  lines.push('', `Archivos (${state.files.length}):`, ...state.files.map((f) => `- ${f.path} · ${f.kind} · ${f.format}${f.valid ? '' : ' · con errores'}`));
  return lines.join('\n');
}
