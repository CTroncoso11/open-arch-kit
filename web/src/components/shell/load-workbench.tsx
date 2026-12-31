import { lazy, useEffect } from 'react';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import { whenIdle } from '../../hooks/when-idle';
import { reloadPage } from '../../store/reload';
import { parseRoute, useHash } from '../cloud/route';
import { Button } from '../ui/Button';

const load = () => import('./Workbench');

/** The server has another version of the editor, or does not answer: without this the page would stay empty. */
export function WorkbenchFailed() {
  const { editorFailed, reload } = shellTexts().files;
  return (
    <main className="grid h-full min-h-0 place-items-center bg-soft px-4">
      <div role="alert" className="flex max-w-[420px] flex-col items-center gap-3 text-center">
        <p className="text-sm text-risk">{editorFailed}</p>
        <Button variant="primary" onClick={() => void reloadPage()}>
          {reload}
        </Button>
      </div>
    </main>
  );
}

/** The editor. The list, the start screen and the login do without it. */
export const Workbench = lazy(() =>
  load().then(
    (m) => ({ default: m.Workbench }),
    () => ({ default: WorkbenchFailed }),
  ),
);

/** True when the address ends in an open diagram: a shared one, a new one, or a file of the folder. */
export function opensDiagram(hash: string): boolean {
  const { kind } = parseRoute(hash);
  if (kind === 'home') return hash.length > 1 && !hash.startsWith('#/');
  return kind === 'doc' || kind === 'share' || kind === 'new';
}

/** Brings the editor before it is needed: at once when the address opens a diagram, else when the browser has nothing to do. */
export function useWorkbenchAhead(): void {
  const isWanted = opensDiagram(useHash());
  useEffect(() => {
    const bring = (): void => void load().catch(() => undefined);
    return isWanted ? bring() : whenIdle(bring);
  }, [isWanted]);
}
