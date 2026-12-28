import { create } from 'zustand';
import { definitionPanel } from '../shell/definition-panel';

export const useTransitionsPanel = definitionPanel();
export const useEffectsPanel = definitionPanel();

export const OWN_KINDS = ['motions', 'transitions', 'effects'] as const;
export type OwnKind = (typeof OWN_KINDS)[number];

/** Which definitions of the file the library of animations shows. */
export const useOwnKind = create<{ kind: OwnKind; setKind: (kind: OwnKind) => void }>()((set) => ({
  kind: 'motions',
  setKind: (kind) => set({ kind }),
}));
