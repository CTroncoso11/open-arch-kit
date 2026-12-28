import { shellTexts } from '../../../src/i18n/shell.ts';
import { useDoc } from '../store/doc';
import { useUi } from '../store/ui';

/** Says what the last change took away, with a button to undo it. The offer ends with the next change. */
export function offerUndo(said: string): void {
  useUi.getState().notify(said, 'info', { label: shellTexts().common.undo, run: () => useDoc.getState().undo() });
  const { past } = useDoc.getState();
  const stop = useDoc.subscribe((s) => {
    if (s.past === past) return;
    stop();
    if (useUi.getState().toast === said) useUi.setState({ toast: undefined });
  });
}
