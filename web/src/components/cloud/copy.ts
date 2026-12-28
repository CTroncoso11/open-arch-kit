import { copyText } from '../../export/clipboard';
import { useUi } from '../../store/ui';
import { errorText } from '../../api/errors';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/** Copies `text` and tells the user with a toast, `notice` when it worked. */
export async function copyWithNotice(text: string, notice: string): Promise<void> {
  const { notify } = useUi.getState();
  try {
    await copyText(text);
    notify(notice);
  } catch (err) {
    notify(collabTexts().docs.copyFailed(errorText(err)), 'bad');
  }
}
