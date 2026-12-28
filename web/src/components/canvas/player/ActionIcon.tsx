import type { ActionKind } from 'oak-format/engine/model/kinds.js';

const PATHS: Readonly<Record<ActionKind, string>> = {
  send: 'M1.5 8H9M9 8a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  play: 'M1.5 8h2.6l1.7-4.5 3 9L10.6 8h3.9',
  set: 'M8 2.5s4 4.3 4 7a4 4 0 0 1-8 0c0-2.7 4-7 4-7z',
  show: 'M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8zM6.3 8a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0',
  hide: 'M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8zM3 13L13 3',
  count: 'M3.5 4.5L5.5 3v10M9 5a2.2 2.2 0 1 1 3.8 1.5L8.8 13h4.7',
  write: 'M2.5 13.5l.8-3.2L11 2.6l2.4 2.4-7.7 7.7zM9.5 4.1l2.4 2.4',
  camera: 'M1.5 5.5h2.3l1.2-2h4l1.2 2h4.3v7.5h-13zM5.6 9a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0',
  insert: 'M1.5 3.5h13M1.5 7h13M8 9.5v5M5.5 12h5',
  update: 'M1.5 3.5h13M1.5 7h13M3 12.5h9.5M10 10l2.5 2.5L10 15',
  delete: 'M1.5 3.5h13M1.5 7h13M5.5 12h5',
  select: 'M1.5 3.5h13M1.5 7h13M4.5 12l2.5 2.5 4.5-4.5',
  data: 'M4.5 2.5h7l2 2v9h-11v-9zM5 7h6M5 10h4',
  value: 'M2.5 7.4V2.8h4.6l6.4 6.4-4.6 4.6zM5.2 5.5h.01',
  run: 'M4 2.5l8 5.5-8 5.5z',
};

/** A small drawing of each kind of action, next to its name. */
export function ActionIcon({ kind }: { kind: ActionKind }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 flex-none text-blue" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[kind]} />
    </svg>
  );
}
