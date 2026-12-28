import type { JsonObject } from 'oak-sync';
import { vi } from 'vitest';
import * as Y from 'yjs';
import type { DocAccess } from '../store/doc';
import { sync } from '../sync/yjs';

/** A browser tab: its own copy of the store and the binding (like a real tab), bound to its own copy of the document. */
export interface Tab {
  doc: Y.Doc;
  store: typeof import('../store/doc');
  cursors: typeof import('../sync/text-cursors');
  /** The commands of the panels and the keyboard, run as this person. */
  runUi: (typeof import('../commands/run'))['runUi'];
  unbind: () => void;
  /** Updates this tab made itself (typing, edits, rewriting the text), not the ones it received. */
  made: number;
}

export const REMOTE = 'remote';
const tabs: Tab[] = [];

export async function openTab(seed: Y.Doc, client: number, file: string, access: DocAccess = 'edit'): Promise<Tab> {
  vi.resetModules();
  const store = await import('../store/doc');
  const binding = await import('../sync/binding');
  const cursors = await import('../sync/text-cursors');
  const { runUi } = await import('../commands/run');
  await (await import('../spec/codec')).loadCodecs();
  const doc = new Y.Doc();
  doc.clientID = client;
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(seed), REMOTE);
  const tab: Tab = { doc, store, cursors, runUi, unbind: () => undefined, made: 0 };
  doc.on('update', (_u: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) tab.made++;
  });
  tab.unbind = binding.bindDoc(doc, { file, access, online: () => true });
  tabs.push(tab);
  return tab;
}

export function closeTabs(): void {
  for (const tab of tabs.splice(0)) tab.unbind();
}

const missing = (from: Tab, to: Tab): Uint8Array => Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc));

/** What `from` has and `to` lacks reaches `to`, as the socket would bring it. */
export const send = (from: Tab, to: Tab): void => Y.applyUpdate(to.doc, missing(from, to), REMOTE);

/** Both send before either receives, as with the server between them. */
export function exchange(a: Tab, b: Tab): void {
  const toA = missing(b, a);
  send(a, b);
  Y.applyUpdate(a.doc, toA, REMOTE);
}

export const model = (tab: Tab): JsonObject => sync.readDoc(tab.doc);

export function seedOf(doc: JsonObject): Y.Doc {
  const seed = new Y.Doc();
  sync.setDoc(seed, doc, REMOTE);
  return seed;
}
