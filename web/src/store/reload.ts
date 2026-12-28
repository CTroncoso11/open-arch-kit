import { shellTexts } from '../../../src/i18n/shell.ts';
import { pendingWork, useDoc } from './doc';
import { keepPage } from './kept-page';
import { useUi } from './ui';

/** Loads the page again, with the same diagram open. What cannot be saved first stops it. */
export async function reloadPage(): Promise<void> {
  if (pendingWork() !== 'none') await useDoc.getState().persist().catch(() => undefined);
  const pending = pendingWork();
  if (pending !== 'none') {
    const texts = shellTexts().language;
    useUi.getState().notify(pending === 'sending' ? texts.sending : texts.saveFirst, 'bad');
    return;
  }
  const { file, page } = useDoc.getState();
  keepPage(file, page);
  location.reload();
}
