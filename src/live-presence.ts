import { z } from 'zod';
import { AGENT_COLOR, AGENT_ID, agentName } from './agent-identity.js';
import type { GestureMessage } from './gesture.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

/** States not updated for this long are dropped, unless their tab still holds an open event stream. */
export const PRESENCE_STALE_MS = 30_000;
export const PRESENCE_SWEEP_MS = 5_000;
export const AGENT_PRESENCE = {
  clientId: AGENT_ID,
  get name(): string {
    return agentName(process.env.OAK_AGENT_NAME);
  },
  color: AGENT_COLOR,
};
const MAX_SELECTION = 200;

const PointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

/** What a tab sends to POST /api/presence: who it is, where it is and its pointer in diagram (SVG user) units. */
export const PresenceBodySchema = z.object({
  clientId: z
    .string()
    .min(1)
    .max(100)
    .refine((id) => id !== AGENT_PRESENCE.clientId, { error: () => serverTexts().presence.reservedClient(AGENT_PRESENCE.clientId) }),
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: () => serverTexts().presence.badColor }),
  file: z.string().max(1000).nullable(),
  page: z.string().max(200).nullable().default(null),
  selection: z.array(z.string().max(500)).max(MAX_SELECTION),
  cursor: PointSchema.nullable(),
});
export type PresenceBody = z.infer<typeof PresenceBodySchema>;
type Point = z.infer<typeof PointSchema>;

export interface AgentEdit {
  page?: string | null;
  selection: readonly string[];
  cursor?: Point | null;
}

export interface PresenceState extends PresenceBody {
  /** Server time (ms) of the last update. */
  at: number;
  agent?: true;
}

export type PresenceEvent = { type: 'snapshot'; peers: PresenceState[] } | { type: 'update'; peer: PresenceState } | { type: 'leave'; clientId: string };

/** A named SSE event, so the panel's plain `message` handler (file changes) never sees it. */
export const presenceMessage = (event: PresenceEvent): string => `event: presence\ndata: ${JSON.stringify(event)}\n\n`;

/** A gesture frame for the other tabs on the same file (named event too: it is never kept, only relayed). */
export const gestureMessage = (message: GestureMessage): string => `event: gesture\ndata: ${JSON.stringify(message)}\n\n`;

export interface PresenceHubOptions {
  now?: () => number;
  staleMs?: number;
}

/** Last presence of every tab (and of the agent), broadcast to every open event stream. */
export class PresenceHub {
  private readonly states = new Map<string, PresenceState>();
  private readonly streams = new Map<string, number>();
  private readonly now: () => number;
  private readonly staleMs: number;

  constructor(
    private readonly emit: (payload: string) => void,
    opts: PresenceHubOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.staleMs = opts.staleMs ?? PRESENCE_STALE_MS;
  }

  list(): PresenceState[] {
    return [...this.states.values()];
  }

  /** Payload for a stream that just opened: everyone already present, or undefined when nobody is. */
  snapshot(): string | undefined {
    return this.states.size > 0 ? presenceMessage({ type: 'snapshot', peers: this.list() }) : undefined;
  }

  /** The file the tab last said it shows (null: none), undefined when it never said. */
  fileOf(clientId: string): string | null | undefined {
    return this.states.get(clientId)?.file;
  }

  connect(clientId: string): void {
    this.streams.set(clientId, (this.streams.get(clientId) ?? 0) + 1);
  }

  /** The tab's last stream closed: it left. */
  disconnect(clientId: string): void {
    const open = (this.streams.get(clientId) ?? 0) - 1;
    if (open > 0) {
      this.streams.set(clientId, open);
      return;
    }
    this.streams.delete(clientId);
    this.leave(clientId);
  }

  update(body: PresenceBody): PresenceState {
    const peer: PresenceState = { ...body, at: this.now() };
    this.put(peer);
    return peer;
  }

  /** The agent changed `file`: it shows up there on `page`, with the elements it touched as its selection and its cursor on the first one. */
  agentEdit(file: string, edit: readonly string[] | AgentEdit): PresenceState {
    const { page = null, selection, cursor = null } = Array.isArray(edit) ? { selection: edit } : (edit as AgentEdit);
    const peer: PresenceState = { ...AGENT_PRESENCE, file, page, selection: selection.slice(0, MAX_SELECTION), cursor, at: this.now(), agent: true };
    this.put(peer);
    return peer;
  }

  leave(clientId: string): void {
    if (this.states.delete(clientId)) this.emit(presenceMessage({ type: 'leave', clientId }));
  }

  sweep(): void {
    const limit = this.now() - this.staleMs;
    for (const s of this.list()) if (s.at < limit && !this.streams.has(s.clientId)) this.leave(s.clientId);
  }

  private put(peer: PresenceState): void {
    this.states.set(peer.clientId, peer);
    this.emit(presenceMessage({ type: 'update', peer }));
  }
}
