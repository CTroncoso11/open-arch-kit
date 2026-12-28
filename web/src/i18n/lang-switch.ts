import { uiLang, type Lang } from 'oak-format/engine/i18n/lang.js';
import { shellTexts } from '../../../src/i18n/shell.ts';
import { pendingWork, undoable, useDoc } from '../store/doc';
import { keepPage } from '../store/kept-page';
import { useUi } from '../store/ui';
import { keepSidePanel } from '../components/shell/side-panels';
import { switchLang } from './detect';

export interface LangSwitch {
  other: Lang;
  /** Says what the button does, in the language it goes to. */
  label: string;
  change: () => void;
}

/** The other language, and how to go to it. The page opens again, so what is not saved yet is saved first; if that fails, the page stays. What can be undone does not come back, and it is said before. */
export function langSwitch(): LangSwitch {
  const other: Lang = uiLang() === 'es' ? 'en' : 'es';
  const change = async (): Promise<void> => {
    if (pendingWork() !== 'none') await useDoc.getState().persist();
    const pending = pendingWork();
    if (pending !== 'none') {
      const texts = shellTexts().language;
      useUi.getState().notify(pending === 'sending' ? texts.sending : texts.saveFirst, 'bad');
      return;
    }
    const { file, page } = useDoc.getState();
    keepPage(file, page);
    keepSidePanel();
    switchLang(other);
  };
  const ask = (): void => {
    if (!undoable(useDoc.getState())) return void change();
    const texts = shellTexts().language;
    useUi.getState().notify(texts.losesUndo, 'info', { label: texts.changeAnyway, run: () => void change() });
  };
  return { other, label: shellTexts().language.switch, change: ask };
}
