import { clipBounds, copyPayload, parseClip, serializeClip, type ClipPayload } from '../../../../src/model/edit/clipboard.ts';
import { runUi } from '../../commands/run';
import { currentDefinitions, currentDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { allBoxes } from './boxes';
import { containerAt } from './dom';
import { isTyping } from './focus';
import { activeCanvas } from './registry';
import { stackIds } from './stack-actions';

const PASTE_STEP = 24;

/** Last copy of this tab: used when the browser gives no clipboard data. */
let memory: { clip: ClipPayload; pastes: number } | undefined;

/** Copies the selected nodes (with the edges between them) and free shapes to the in-memory clipboard; undefined when none is selected. */
export function copySelection(): ClipPayload | undefined {
  const sel = useSelection.getState().selection;
  const doc = currentDoc();
  const clip = doc && activeCanvas()?.svg() ? copyPayload(doc, stackIds(sel), allBoxes(), currentDefinitions()) : undefined;
  if (clip) memory = { clip, pastes: 0 };
  return clip;
}

/**
 * Pastes at the pointer when it is over the drawing (the copy is centred on it), else next to where the nodes were
 * copied, one step further for every repeated paste. New ids, internal edges kept, one undo step.
 */
export function pasteNodes(clip: ClipPayload): boolean {
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  const bounds = clipBounds(clip);
  if (!canvas || !svg || !bounds) return false;
  const pointer = canvas.pointer?.();
  const same = memory?.clip === clip ? memory : undefined;
  const step = pointer ? 0 : PASTE_STEP * ((same?.pastes ?? 0) + 1);
  const origin = pointer ? { x: pointer.x - bounds.w / 2, y: pointer.y - bounds.h / 2 } : { x: bounds.x + step, y: bounds.y + step };
  const target = containerAt(svg, { x: origin.x + bounds.w / 2, y: origin.y + bounds.h / 2 }, true);
  const into = target.kind === 'root' ? {} : { into: target.id };
  const { changed } = runUi('paste', { clip: serializeClip(clip), x: origin.x, y: origin.y, ...into });
  if (!changed) return false;
  if (same) same.pastes++;
  return true;
}

function onCopy(e: ClipboardEvent, cut: boolean): void {
  if (e.defaultPrevented || isTyping(e.target)) return;
  const clip = copySelection();
  if (!clip) return;
  e.preventDefault();
  const text = serializeClip(clip);
  if (e.clipboardData) e.clipboardData.setData('text/plain', text);
  else void navigator.clipboard?.writeText(text).catch(() => undefined);
  if (cut) runUi('delete', { ids: stackIds(useSelection.getState().selection) });
}

/** Only our own payload is pasted; any other clipboard text is left to the browser. */
function onPaste(e: ClipboardEvent): void {
  if (e.defaultPrevented || isTyping(e.target) || !activeCanvas()?.svg()) return;
  const text = e.clipboardData?.getData('text/plain');
  const clip = text === undefined ? memory?.clip : parseClip(text);
  if (!clip) return;
  e.preventDefault();
  pasteNodes(memory?.clip && serializeClip(memory.clip) === text ? memory.clip : clip);
}

/** Copy / cut / paste on the app document and on each preview frame (keys typed inside the iframe fire there). */
export function bindClipboard(doc: Document): () => void {
  const copy = (e: ClipboardEvent): void => onCopy(e, false);
  const cut = (e: ClipboardEvent): void => onCopy(e, true);
  doc.addEventListener('copy', copy);
  doc.addEventListener('cut', cut);
  doc.addEventListener('paste', onPaste);
  return () => {
    doc.removeEventListener('copy', copy);
    doc.removeEventListener('cut', cut);
    doc.removeEventListener('paste', onPaste);
  };
}
