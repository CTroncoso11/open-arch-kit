import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import { fourPanelTexts } from '../../../src/i18n/four-panel.ts';
import { currentFileDoc, useDoc } from './doc';
import { useUi } from './ui';

/** Undefined while the text cannot be read. */
function needsNewer(): boolean | undefined {
  const doc = currentFileDoc();
  return doc && Number(doc.format ?? 1) >= FORMAT_FOUR;
}

/** Says once for each file that a change made it need a newer Oak. A file that is opened like that says nothing. */
export function watchFormatRaise(): () => void {
  /** The file that can still be raised: open, whole and of an older format. */
  let older: string | undefined;
  const look = (): void => {
    const { file, loading, comparing } = useDoc.getState();
    if (file && !loading && !comparing && needsNewer() === false) older = file;
  };
  look();
  const said = new Set<string>();
  return useDoc.subscribe((s, prev) => {
    if (s.file !== prev.file || s.loading) older = undefined;
    if (s.loading || s.comparing || !s.file || said.has(s.file) || (s.text === prev.text && s.loading === prev.loading && s.file === prev.file)) return;
    if (older !== s.file) return look();
    if (!needsNewer()) return;
    said.add(s.file);
    useUi.getState().notify(fourPanelTexts().format.raised, 'info');
  });
}
