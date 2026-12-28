import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { DefinitionKey } from './DefinitionLevels';

interface DefinitionPanelState {
  open: boolean;
  /** The definition on screen; undefined shows the list. A name can be in the file and in the page at once. */
  editing: DefinitionKey | undefined;
  setOpen: (open: boolean) => void;
  edit: (key: DefinitionKey | undefined) => void;
}

/** A panel with definitions takes the right column; `side-panels.ts` closes the others. */
export const definitionPanel = (): UseBoundStore<StoreApi<DefinitionPanelState>> =>
  create<DefinitionPanelState>()((set) => ({
    open: false,
    editing: undefined,
    setOpen: (open) => set({ open, editing: undefined }),
    edit: (editing) => set({ editing }),
  }));
