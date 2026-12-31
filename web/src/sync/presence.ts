import type { Awareness } from 'y-protocols/awareness';
import type { Transaction } from 'yjs';
import { z } from 'zod';
import { boundGesture, type GestureFrame } from '../../../src/gesture.ts';
import { AGENT_CLIENT_ID, colorFor } from '../api/identity';
import { PointSchema, type PresenceBody, type PresencePeer } from '../api/schemas';
import { useDoc } from '../store/doc';
import { useGestures } from '../store/gestures';
import { cursorPending, dropCursor, resetCursors } from '../store/cursors';
import { usePresence } from '../store/presence';

/** Peers write their own color, and it ends up in a CSS property: only a plain hex color passes. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const AwarenessStateSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), color: z.string() }),
  cursor: PointSchema.nullish(),
  selection: z.array(z.string()).optional(),
  page: z.string().nullish(),
});

/** What this tab publishes about itself; the room already says which document it is on. Its pointer goes apart (cursor-port). */
export type LocalPresence = Pick<PresenceBody, 'name' | 'color' | 'selection' | 'page'>;

export interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}

/** The other clients of a room as presence peers; they are all on `file`, the document of the room. */
export function peersOf(states: ReadonlyMap<number, unknown>, self: number, file: string, at: number = Date.now()): Record<string, PresencePeer> {
  const peers: Record<string, PresencePeer> = {};
  for (const [client, raw] of states) {
    const state = client === self ? undefined : AwarenessStateSchema.safeParse(raw);
    if (!state?.success) continue;
    const { user, cursor, selection, page } = state.data;
    const agent = user.id === AGENT_CLIENT_ID;
    const clientId = agent ? AGENT_CLIENT_ID : String(client);
    const color = HEX_COLOR.test(user.color) ? user.color : colorFor(user.id);
    const peer: PresencePeer = { clientId, name: user.name, color, file, page: page ?? null, selection: selection ?? [], cursor: cursor ?? null, at };
    peers[clientId] = agent ? { ...peer, agent: true } : peer;
  }
  return peers;
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Feeds the presence store from `awareness` until the returned stop; a new agent selection counts as an agent edit. */
export function bindPresence(awareness: Awareness, file: string): () => void {
  /** What the peers show of each client: a frame of a drag changes its state too, and must not read everybody again. */
  const shown = new Map<number, string>();
  const changed = (client: number): boolean => {
    const state = AwarenessStateSchema.safeParse(awareness.getStates().get(client));
    const next = state.success ? JSON.stringify(state.data) : undefined;
    if (next === shown.get(client)) return false;
    if (next === undefined) shown.delete(client);
    else shown.set(client, next);
    return true;
  };
  const read = (): void => {
    const peers = peersOf(awareness.getStates(), awareness.clientID, file);
    const agent = peers[AGENT_CLIENT_ID];
    const before = usePresence.getState().peers[AGENT_CLIENT_ID];
    const agentEdit = agent !== undefined && agent.selection.length > 0 && !sameList(agent.selection, before?.selection ?? []);
    usePresence.getState().setPeers(peers, agentEdit);
  };
  const onChange = ({ added, updated, removed }: AwarenessChange): void => {
    for (const client of removed) dropCursor(String(client));
    const news = [...added, ...updated, ...removed].filter((client) => client !== awareness.clientID && changed(client));
    if (news.length > 0) read();
  };
  awareness.on('change', onChange);
  for (const client of awareness.getStates().keys()) changed(client);
  read();
  return () => {
    awareness.off('change', onChange);
    resetCursors();
    usePresence.getState().reset();
  };
}

const gestureIn = (state: unknown): unknown => (typeof state === 'object' && state !== null && 'gesture' in state ? state.gesture : undefined);

/** Feeds the live gestures of the others in the room to the gestures store until the returned stop. */
export function bindGestures(awareness: Awareness, file: string): () => void {
  const read = (client: number): void => {
    const state = awareness.getStates().get(client);
    const raw = gestureIn(state);
    // The agent's changes are written by the server, under a client id of its own.
    const signed = AwarenessStateSchema.safeParse(state).data?.user.id !== AGENT_CLIENT_ID;
    useGestures.getState().receive(String(client), file, raw === undefined || raw === null ? null : (boundGesture(raw) ?? null), Date.now(), cursorPending(String(client)), signed);
  };
  const onChange = ({ added, updated, removed }: AwarenessChange): void => {
    for (const client of [...added, ...updated]) if (client !== awareness.clientID) read(client);
    for (const client of removed) useGestures.getState().drop(String(client));
  };
  const onTransaction = ({ local, beforeState, afterState }: Transaction): void => {
    if (local) return;
    for (const [client, clock] of afterState) if (clock > (beforeState.get(client) ?? 0)) useGestures.getState().changed(String(client), useDoc.getState().text);
  };
  awareness.doc.on('afterTransaction', onTransaction);
  awareness.on('change', onChange);
  for (const client of awareness.getStates().keys()) if (client !== awareness.clientID) read(client);
  return () => {
    awareness.off('change', onChange);
    awareness.doc.off('afterTransaction', onTransaction);
    useGestures.getState().reset();
  };
}

/** Writes (or clears) this tab's live gesture, keeping the rest of its awareness state. */
export function writeGesture(awareness: Awareness, gesture: GestureFrame | null): void {
  awareness.setLocalState({ ...awareness.getLocalState(), gesture });
}

/** Publishes this tab's user, selection and page; the rest of its state (the code panel cursor) stays. */
export function writePresence(awareness: Awareness, userId: string, body: LocalPresence): void {
  awareness.setLocalState({
    ...awareness.getLocalState(),
    user: { id: userId, name: body.name, color: body.color },
    selection: body.selection,
    page: body.page,
  });
}
