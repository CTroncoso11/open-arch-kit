import { create } from 'zustand';
import { sameDatum, type DataKind, type DatumKey } from './kinds';

interface DataPanelState {
  open: boolean;
  /** Only these are in the list; undefined shows all. */
  kind: DataKind | undefined;
  /** The datum that is open in the list. */
  editing: DatumKey | undefined;
  /** The step that asks for the type of a new one. */
  isAdding: boolean;
  /** It was asked for in a box: only what has a place in it can be chosen. */
  isHere: boolean;
  /** What was made just now: its editor puts the keyboard on the name, and then says `setMade(undefined)`. */
  made: DatumKey | undefined;
  setOpen: (open: boolean) => void;
  setKind: (kind: DataKind | undefined) => void;
  edit: (key: DatumKey | undefined) => void;
  setAdding: (on: boolean, here?: boolean) => void;
  setMade: (key: DatumKey | undefined) => void;
}

const CLOSED = { editing: undefined, isAdding: false, isHere: false, made: undefined } as const;

/** All the data of the file, in the right column; `side-panels.ts` closes the other panels. */
export const useDataPanel = create<DataPanelState>()((set) => ({
  open: false,
  kind: undefined,
  ...CLOSED,
  setOpen: (open) => set({ open, ...CLOSED }),
  setKind: (kind) => set({ kind, ...CLOSED }),
  edit: (editing) => set(({ made }) => ({ editing, isAdding: false, made: sameDatum(made, editing) ? made : undefined })),
  setAdding: (isAdding, isHere = false) => set({ ...CLOSED, isAdding, isHere }),
  setMade: (made) => set({ made }),
}));

/** Opens the panel with one kind of data in the list, or with one datum open. */
export function openData(at?: DataKind | DatumKey): void {
  const { setOpen } = useDataPanel.getState();
  setOpen(true);
  if (typeof at === 'object') useDataPanel.setState({ kind: undefined, editing: at });
  else useDataPanel.setState({ kind: at });
}
