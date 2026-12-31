/// <reference path="../../build/panel-data.d.ts" />
import { DATA_BASE } from 'virtual:panel-data';
import { z } from 'zod';
import { RelayedGestureSchema, type GestureMessage } from '../../../src/gesture.ts';
import { IconBodiesFileSchema, IconIndexFileSchema, IconManifestSchema } from 'oak-format/engine/model/icons/schema.js';
import type { IconBodiesFile, IconIndexFile, IconLibMeta, IconManifest } from 'oak-format/engine/model/icons/types.js';
import { BrandIndexSchema, searchBrandIndex } from '../../../src/model/icons/brands.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { SqlDialectSchema, type SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { PANEL_CLIENT_ID } from './panel';
import {
  AgentViewEventSchema,
  ChangeEventSchema,
  FilesResponseSchema,
  PreviewErrorSchema,
  PresenceEventSchema,
  StarterSchema,
  VocabSchema,
  type AgentViewEvent,
  type BrandIcon,
  type DiagramType,
  type ChangeEvent,
  type Diagnostic,
  type EditableFormat,
  type FilesResponse,
  type PanelReport,
  type PresenceBody,
  type PresenceEvent,
  type Vocab,
} from './schemas';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

export { MOTION_PRESETS, type MotionPreset } from 'oak-format/engine/model/kinds.js';

export interface DiscoverDbRequest {
  url?: string;
  sqlitePath?: string;
  dialect?: SqlDialect;
  schemas?: string[];
  tables?: string[];
  full?: boolean;
}

const DiscoverDbResultSchema = z.object({
  text: z.string(),
  name: z.string(),
  dialect: SqlDialectSchema,
  warnings: z.array(z.string()),
});
type DiscoverDbResult = z.infer<typeof DiscoverDbResultSchema>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly diagnostics: Diagnostic[] = [],
  ) {
    super(message);
  }
}

export async function failure(res: Response): Promise<ApiError> {
  const text = await res.text();
  const parsed = PreviewErrorSchema.safeParse(parseJson(text));
  if (parsed.success) return new ApiError(res.status, parsed.data.error, parsed.data.errors);
  return new ApiError(res.status, text || res.statusText);
}

export async function getJson<S extends z.ZodType>(url: string, schema: S, init?: RequestInit): Promise<z.infer<S>> {
  const res = await fetch(url, init);
  if (!res.ok) throw await failure(res);
  return schema.parse(await res.json());
}

export const jsonBody = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  signal,
});

export const saveBody = (file: string, text: string, base?: string): string => JSON.stringify({ file, text, client: PANEL_CLIENT_ID, ...(base === undefined ? {} : { base }) });

const q = (file: string): string => encodeURIComponent(file);

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const panelCache = new Map<string, Promise<unknown>>();

/** URL of a file in the build's static data directory (`/data/<hash>/...`). */
export const panelDataUrl = (path: string): string => `${DATA_BASE}/${path}`;

/** Forgets loaded and in-flight data files so a test can start again with an empty page cache. */
export function resetPanelDataCache(): void {
  panelCache.clear();
}

async function fetchPanel(path: string): Promise<Response> {
  const res = await fetch(panelDataUrl(path));
  if (res.status === 404) throw new Error(panelTexts().preview.newVersion);
  if (!res.ok) throw await failure(res);
  return res;
}

function cachedPanel<T>(path: string, load: () => Promise<T>): Promise<T> {
  const hit = panelCache.get(path);
  if (hit) return hit as Promise<T>;
  let task!: Promise<T>;
  task = load().catch((err: unknown) => {
    if (panelCache.get(path) === task) panelCache.delete(path);
    throw err;
  });
  panelCache.set(path, task);
  return task;
}

/** A data file as text, parsed, cached once per page; an error drops the cached request so it can be tried again. */
export async function panelText(path: string): Promise<string> {
  return cachedPanel(path, async () => {
    const res = await fetchPanel(path);
    return res.text();
  });
}

/** A data file as JSON, validated with `schema`, cached once per page; an error drops the cached request so it can be tried again. */
export function panelJson<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> {
  return cachedPanel(path, async () => {
    const res = await fetchPanel(path);
    return schema.parse(await res.json());
  });
}

const viewListeners = new Set<(event: AgentViewEvent) => void>();

export const api = {
  files: (): Promise<FilesResponse> => getJson('/api/files', FilesResponseSchema),
  vocab: (): Promise<Vocab> => panelJson(`vocab/${uiLang()}.json`, VocabSchema),
  icons: async (query: string): Promise<BrandIcon[]> => {
    const index = await panelJson('brands.json', BrandIndexSchema);
    return searchBrandIndex(index, query.replace(/^(si|cloud):/, ''), 30);
  },
  iconLibs: (): Promise<IconManifest> => panelJson('icon-libs/manifest.json', IconManifestSchema),
  iconIndex: (meta: IconLibMeta): Promise<IconIndexFile> => panelJson(`icon-libs/${meta.id}/index.json`, IconIndexFileSchema),
  iconShard: (meta: IconLibMeta, n: number): Promise<IconBodiesFile> => panelJson(`icon-libs/${meta.id}/${n}.json`, IconBodiesFileSchema),
  sprite: (): Promise<string> => panelText('sprite.svg'),

  async source(file: string): Promise<string> {
    const res = await fetch(`/api/source?file=${q(file)}`);
    if (!res.ok) throw await failure(res);
    return res.text();
  },

  /**
   * With `base` (the text this tab last loaded or saved) the server refuses with 409 when the file on disk is no longer
   * that text; without it the save overwrites. `client` lets the change event say this tab wrote the file.
   */
  async save(file: string, text: string, base?: string): Promise<void> {
    const res = await fetch('/api/source', { ...jsonBody('PUT', {}), body: saveBody(file, text, base) });
    if (!res.ok) throw await failure(res);
  },

  /** A save that goes on when the page is gone. */
  async saveOnLeave(body: string): Promise<void> {
    const res = await fetch('/api/source', { ...jsonBody('PUT', {}), body, keepalive: true });
    if (!res.ok) throw await failure(res);
  },

  /** Writes a NEW file; fails with status 409 when it already exists. */
  async createFile(file: string, text: string): Promise<void> {
    const res = await fetch('/api/source', jsonBody('PUT', { file, text, create: true }));
    if (!res.ok) throw await failure(res);
  },

  /** Listens to the agent's `view` requests (POST /api/agent/view) on the stream opened by `events`; returns the unsubscribe. */
  onAgentView(listener: (event: AgentViewEvent) => void): () => void {
    viewListeners.add(listener);
    return () => viewListeners.delete(listener);
  },

  /** The starter spec of a diagram type (what «Nuevo» writes), to add as a page. */
  starter: (type: DiagramType): Promise<JsonObject> => panelJson(`starters/${uiLang()}/${type}.json`, StarterSchema),

  async create(name: string, type: DiagramType, format: EditableFormat): Promise<string> {
    const res = await fetch('/api/new', jsonBody('POST', { name, type, format }));
    if (!res.ok) throw await failure(res);
    const body: unknown = await res.json();
    if (typeof body === 'object' && body !== null && 'path' in body && typeof body.path === 'string') return body.path;
    throw new ApiError(500, panelTexts().api.invalidNew);
  },

  discoverDb: (body: DiscoverDbRequest): Promise<DiscoverDbResult> =>
    getJson('/api/discover-db', DiscoverDbResultSchema, jsonBody('POST', body)),

  async reportPanel(report: PanelReport): Promise<void> {
    const res = await fetch('/api/panel', jsonBody('PUT', report));
    if (!res.ok) throw await failure(res);
  },

  async presence(body: PresenceBody): Promise<void> {
    const res = await fetch('/api/presence', jsonBody('POST', body));
    if (!res.ok) throw await failure(res);
  },

  async gesture(message: GestureMessage): Promise<void> {
    const res = await fetch('/api/gesture', jsonBody('POST', message));
    if (!res.ok) throw await failure(res);
  },

  /**
   * With `client`, the server forgets this tab's panel report and presence when the stream closes. File changes come as
   * plain messages, presence as named `presence` events, live gestures of the other tabs as `gesture` events, agent view
   * requests as named `view` events (see onAgentView).
   */
  events(
    onChange: (event: ChangeEvent) => void,
    onStatus: (online: boolean) => void,
    client?: string,
    onPresence?: (event: PresenceEvent) => void,
    onGesture?: (message: GestureMessage) => void,
  ): () => void {
    const es = new EventSource(client ? `/api/events?client=${encodeURIComponent(client)}` : '/api/events');
    es.onopen = () => onStatus(true);
    es.onerror = () => onStatus(false);
    es.onmessage = (ev: MessageEvent<string>) => {
      const parsed = ChangeEventSchema.safeParse(parseJson(ev.data));
      if (parsed.success) onChange(parsed.data);
    };
    if (onPresence) {
      es.addEventListener('presence', (ev: MessageEvent<string>) => {
        const parsed = PresenceEventSchema.safeParse(parseJson(ev.data));
        if (parsed.success) onPresence(parsed.data);
      });
    }
    if (onGesture) {
      es.addEventListener('gesture', (ev: MessageEvent<string>) => {
        const parsed = RelayedGestureSchema.safeParse(parseJson(ev.data));
        if (parsed.success) onGesture(parsed.data);
      });
    }
    es.addEventListener('view', (ev: MessageEvent<string>) => {
      const parsed = AgentViewEventSchema.safeParse(parseJson(ev.data));
      if (parsed.success) for (const listener of viewListeners) listener(parsed.data);
    });
    return () => es.close();
  },
};
