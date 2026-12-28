import { useEffect } from 'react';
import { useCloud } from '../components/cloud/state';
import { fileStem } from '../components/shell/navigation';
import { useDoc } from '../store/doc';
import { useCurrentFile } from '../store/workspace';

/** The name of what is open: the shared document, or the file. */
export function useDocName(): string | undefined {
  const title = useCloud((s) => s.current?.title);
  const file = useCurrentFile();
  return title ?? (file ? file.title || fileStem(file.path) : undefined);
}

export function usePageTitle(): void {
  const name = useDocName();
  const dirty = useDoc((s) => s.saveState !== 'saved');
  useEffect(() => {
    document.title = `${dirty && name ? '● ' : ''}${name ? `${name} · ` : ''}Oak`;
  }, [dirty, name]);
}
