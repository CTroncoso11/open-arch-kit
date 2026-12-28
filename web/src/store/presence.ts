import { create } from 'zustand';
import { browserStorage, cleanName, loadIdentity, saveIdentity, type Identity } from '../api/identity';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { PresenceEvent, PresencePeer } from '../api/schemas';
import type { Point } from 'oak-format/engine/model/model.js';
import { currentView, useDoc } from './doc';

/** Where a tab is: the open file and, in a pages document, the active page. */
export interface Place {
  file: string | null;
  page: string | null;
}

interface PresenceState {
  me: Identity;
  /** This tab's pointer in diagram units; null when it is off the drawing. */
  cursor: Point | null;
  /** Everyone else present, keyed by client id (the agent is "agent"). */
  peers: Record<string, PresencePeer>;
  /** Grows with every agent edit received live (not with snapshots), so the canvas shows each one once. */
  agentEdits: number;
  setCursor: (cursor: Point | null) => void;
  rename: (name: string) => void;
  apply: (event: PresenceEvent) => void;
  /** Replaces everyone at once (collaborative mode, from awareness); `agentEdit` counts one more live agent edit. */
  setPeers: (peers: Record<string, PresencePeer>, agentEdit: boolean) => void;
  reset: () => void;
}

const round = (v: number): number => Math.round(v * 10) / 10;

export const usePresence = create<PresenceState>()((set, get) => ({
  me: loadIdentity(browserStorage(), PANEL_CLIENT_ID),
  cursor: null,
  peers: {},
  agentEdits: 0,

  setCursor(cursor) {
    const next = cursor && { x: round(cursor.x), y: round(cursor.y) };
    const now = get().cursor;
    if (next?.x === now?.x && next?.y === now?.y) return;
    set({ cursor: next });
  },

  rename(raw) {
    const name = cleanName(raw);
    if (!name || name === get().me.name) return;
    const me = { ...get().me, name };
    saveIdentity(browserStorage(), me);
    set({ me });
  },

  apply(event) {
    switch (event.type) {
      case 'snapshot':
        return set({ peers: Object.fromEntries(event.peers.filter((p) => p.clientId !== PANEL_CLIENT_ID).map((p) => [p.clientId, p])) });
      case 'update': {
        const { peer } = event;
        if (peer.clientId === PANEL_CLIENT_ID) return;
        return set((s) => ({ peers: { ...s.peers, [peer.clientId]: peer }, agentEdits: peer.agent ? s.agentEdits + 1 : s.agentEdits }));
      }
      case 'leave': {
        if (!(event.clientId in get().peers)) return;
        const peers = { ...get().peers };
        delete peers[event.clientId];
        return set({ peers });
      }
    }
  },

  setPeers: (peers, agentEdit) => set((s) => ({ peers, agentEdits: agentEdit ? s.agentEdits + 1 : s.agentEdits })),

  reset: () => set({ peers: {} }),
}));

/** Same file and page; the agent edits whole files, so for it the file is enough. */
export const isHere = (peer: PresencePeer, place: Place): boolean =>
  place.file !== null && peer.file === place.file && (peer.agent === true || peer.page === place.page);

export function currentPlace(): Place {
  const view = currentView();
  return { file: useDoc.getState().file ?? null, page: view && view.kind !== 'plain' ? view.page.id : null };
}

/** The peers on the file and page this tab shows. */
export const peersHere = (peers: Record<string, PresencePeer>, place: Place = currentPlace()): PresencePeer[] => Object.values(peers).filter((p) => isHere(p, place));
