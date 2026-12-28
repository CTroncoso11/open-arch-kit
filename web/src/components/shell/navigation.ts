import { currentFileDoc, useDoc } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { isCollab } from '../../sync/mode';
import { HOME_HASH, navigate } from '../cloud/route';
import { shellTexts } from '../../../../src/i18n/shell.ts';

/** The file's name without its folder or its extension. */
export const fileStem = (path: string): string => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');

export async function switchFile(path: string): Promise<void> {
  const ws = useWorkspace.getState();
  if (path === ws.current) return;
  const doc = useDoc.getState();
  if (doc.saveState === 'dirty' || doc.saveState === 'error') {
    if (doc.autosave && currentFileDoc()) await doc.persist();
    const after = useDoc.getState();
    const t = shellTexts().files;
    if (after.saveState !== 'saved' && !confirm(t.discard(after.file ?? t.currentFile))) return;
  }
  ws.select(path);
}

/** Back to the start screen: the folder's files, or the document list in collaboration mode. */
export async function goHome(): Promise<void> {
  if (isCollab()) navigate(HOME_HASH);
  else await switchFile('');
}

export function stepFile(delta: 1 | -1): void {
  const { files, current } = useWorkspace.getState();
  const ordered = files;
  const next = ordered[ordered.findIndex((f) => f.path === current) + delta];
  if (next) void switchFile(next.path);
}
