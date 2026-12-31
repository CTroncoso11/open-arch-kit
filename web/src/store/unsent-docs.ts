import { useSync } from '../sync/status';
import { KEYS, parsedOf, readLocal, writeLocal } from './browser-storage';
import { useDoc } from './doc';

/** Shared documents with changes of this browser that the server does not have: their copy here is the only one. */
export function unsentDocs(): string[] {
  const kept = parsedOf(readLocal(KEYS.unsent));
  return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
}

export function markUnsent(docId: string, isUnsent: boolean): void {
  const marked = unsentDocs();
  if (marked.includes(docId) === isUnsent) return;
  const next = isUnsent ? [...marked, docId] : marked.filter((id) => id !== docId);
  writeLocal(KEYS.unsent, next.length > 0 ? JSON.stringify(next) : undefined);
}

/** Notes it for the open document, and takes the note away only once the server has said that it has everything. */
export function watchUnsent(): () => void {
  const note = (): void => {
    const { docId, status, synced } = useSync.getState();
    const { file, saveState } = useDoc.getState();
    if (docId === undefined || !file?.startsWith(`${docId}.`)) return;
    if (saveState === 'dirty' || saveState === 'error') markUnsent(docId, true);
    else if (saveState === 'saved' && synced && status === 'online') markUnsent(docId, false);
  };
  const stops = [
    useDoc.subscribe((s, prev) => {
      if (s.saveState !== prev.saveState) note();
    }),
    useSync.subscribe(note),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
