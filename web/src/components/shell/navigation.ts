import { switchFile, useWorkspace } from '../../store/workspace';
import { isCollab } from '../../sync/mode';
import { HOME_HASH, navigate } from '../cloud/route';

export { switchFile };

/** The file's name without its folder or its extension. */
export const fileStem = (path: string): string => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');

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
