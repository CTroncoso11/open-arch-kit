import { DOC_SOURCE } from 'oak-sync';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { z } from 'zod';
import { peersOf, type AwarenessChange } from './presence';
import { setTextCursorReporter, useTextCursors, type TextCursor, type TextSelection } from './text-cursor-store';
import { sourceOf } from './text-source';

export { reportTextCursor, useTextCursors, type TextCursor, type TextSelection } from './text-cursor-store';

/** Positions are Yjs relative positions, so they follow the letters around them while people type. */
const StateSchema = z.object({ text: z.object({ format: z.string(), anchor: z.unknown(), head: z.unknown() }).nullish() });

function indexIn(ydoc: Y.Doc, text: Y.Text, json: unknown): number | undefined {
  if (typeof json !== 'object' || json === null) return undefined;
  try {
    const at = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(json), ydoc);
    return at?.type === text ? at.index : undefined;
  } catch {
    return undefined;
  }
}

const sameCursors = (a: readonly TextCursor[], b: readonly TextCursor[]): boolean =>
  a.length === b.length && a.every((c, i) => {
    const d = b[i];
    return d !== undefined && c.clientId === d.clientId && c.anchor === d.anchor && c.head === d.head && c.name === d.name && c.color === d.color;
  });

/**
 * Shares this tab's cursor in the shared text of `format` through `awareness`, and keeps `useTextCursors` on everyone
 * else's (people in `file`), until the returned stop.
 */
export function bindTextCursors(awareness: Awareness, ydoc: Y.Doc, format: string, file: string): () => void {
  const source = ydoc.getMap(DOC_SOURCE);
  let mine: TextSelection | undefined;
  let publishedIn: Y.Text | undefined;

  const publish = (): void => {
    const text = sourceOf(ydoc, format);
    publishedIn = mine && text;
    const at = (index: number): unknown => text && Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index));
    awareness.setLocalStateField('text', mine && text ? { format, anchor: at(mine.anchor), head: at(mine.head) } : null);
  };

  const read = (): void => {
    const text = sourceOf(ydoc, format);
    const states = awareness.getStates();
    const peers = peersOf(states, awareness.clientID, file);
    const cursors: TextCursor[] = [];
    for (const [client, raw] of text ? states : []) {
      const peer = peers[String(client)];
      const state = StateSchema.safeParse(raw);
      const cursor = state.success ? state.data.text : undefined;
      if (!text || !peer || !cursor || cursor.format !== format) continue;
      const anchor = indexIn(ydoc, text, cursor.anchor);
      const head = indexIn(ydoc, text, cursor.head);
      if (anchor !== undefined && head !== undefined) cursors.push({ clientId: peer.clientId, name: peer.name, color: peer.color, anchor, head });
    }
    if (!sameCursors(cursors, useTextCursors.getState().cursors)) useTextCursors.setState({ cursors });
  };

  /** What this module reads of each client: a frame of a drag or a move of the pointer changes the state too, and must not read everybody again. */
  const shown = new Map<number, string>();
  const changed = (client: number): boolean => {
    const state = awareness.getStates().get(client);
    const next = state && JSON.stringify([state.user, state.page, state.text]);
    if (next === shown.get(client)) return false;
    if (next === undefined) shown.delete(client);
    else shown.set(client, next);
    return true;
  };
  const onChange = ({ added, updated, removed }: AwarenessChange): void => {
    // Each client is noted, also after the first one that changed.
    const news = [...added, ...updated, ...removed].filter((client) => client !== awareness.clientID && changed(client));
    if (news.length > 0) read();
  };

  const onText = (): void => {
    if (mine && sourceOf(ydoc, format) !== publishedIn) publish();
    read();
  };

  setTextCursorReporter((selection) => {
    mine = selection;
    publish();
  });
  awareness.on('change', onChange);
  for (const client of awareness.getStates().keys()) changed(client);
  source.observeDeep(onText);
  read();
  return () => {
    setTextCursorReporter(undefined);
    awareness.off('change', onChange);
    source.unobserveDeep(onText);
    awareness.setLocalStateField('text', null);
    useTextCursors.setState({ cursors: [], writing: false });
  };
}
