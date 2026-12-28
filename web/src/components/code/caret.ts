import type { Point } from 'oak-format/engine/model/model.js';
import type { CodeMode } from './highlight';
import { lineAt, lineStarts, lineTextAt } from './text-lines';
import type { Selection } from '../../store/selected';

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ARROW_LINE = /(^|[^-<>])(<-{1,2}>?|-{1,2}>{1,2}|-\.->|\.\.>|==>|--)/;

/** JSON: the n-th `"from":` after the edge list and the `"id": "…"` of a node. Text formats: the n-th arrow line, and the line declaring the id (else the first mention). */
function textOffset(text: string, sel: Selection, json: boolean): number {
  if (sel.kind === 'edge') {
    if (!json) {
      const lines = text.split('\n');
      let seen = -1;
      for (let i = 0, at = 0; i < lines.length; at += (lines[i]?.length ?? 0) + 1, i++) {
        const line = lines[i] ?? '';
        if (!line.trimStart().startsWith('#') && ARROW_LINE.test(line) && ++seen === sel.index) return at;
      }
      return -1;
    }
    const start = text.search(/"(edges|relations|transitions)"\s*:/);
    if (start < 0) return -1;
    const from = /"from"\s*:/g;
    from.lastIndex = start;
    for (let i = 0, m = from.exec(text); m; i++, m = from.exec(text)) if (i === sel.index) return m.index;
    return -1;
  }
  const id = sel.kind === 'node' || sel.kind === 'shape' ? (sel.ids.length === 1 ? sel.ids[0] : undefined) : sel.kind === 'zone' || sel.kind === 'lane' ? sel.id : undefined;
  if (id === undefined) return -1;
  const name = escapeRegExp(id);
  if (json) return text.search(new RegExp(`"id"\\s*:\\s*"${name}"`));
  const declared = new RegExp(`^(\\s*(?:[A-Za-z][\\w-]*\\s+)?)${name}(?![\\w.-])`, 'm').exec(text);
  const hit = declared ?? new RegExp(`(^|[^\\w.-])${name}(?![\\w.-])`, 'm').exec(text);
  return hit ? hit.index + (hit[1]?.length ?? 0) : -1;
}

export function markLineOf(text: string, sel: Selection, mode: CodeMode): number {
  const at = textOffset(text, sel, mode === 'json');
  return at < 0 ? 0 : lineAt(lineStarts(text), at);
}

/** Where the text starts in the code layers, how wide one letter is (the font is monospaced) and how high a line. */
export interface TextMetrics {
  x: number;
  y: number;
  ch: number;
  line: number;
}

/** Brings a line in sight, with some of what is before it. */
export function revealLine(ta: HTMLTextAreaElement, line: number, { line: height }: TextMetrics): void {
  const top = (line - 1) * height;
  if (top < ta.scrollTop || top + height > ta.scrollTop + ta.clientHeight - height) ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
}

/** An empty mark whose position is where the text before it ends. */
function newProbe(): HTMLSpanElement {
  const probe = document.createElement('span');
  // With the height of its line, and not only that of its letters.
  probe.style.display = 'inline-block';
  probe.textContent = '​';
  return probe;
}

const SAMPLE = 64;

export function textMetrics(mirror: HTMLElement): TextMetrics {
  const probe = newProbe();
  mirror.textContent = '0'.repeat(SAMPLE);
  mirror.append(probe);
  const end = probe.offsetLeft;
  mirror.textContent = '';
  mirror.append(probe);
  const { offsetLeft: x, offsetTop: y } = probe;
  mirror.textContent = '\n';
  mirror.append(probe);
  const line = probe.offsetTop - y;
  mirror.textContent = '';
  return { x, y, ch: (end - x) / SAMPLE, line };
}

/** Where an offset is in what is seen of the text area. Only its line is measured: a letter can be wider than the others. */
export function caretPoint(mirror: HTMLElement, ta: HTMLTextAreaElement, offset: number, { y, line: height }: TextMetrics): Point {
  const { start } = lineTextAt(ta.value, offset);
  const probe = newProbe();
  mirror.textContent = ta.value.slice(start, offset);
  mirror.append(probe);
  const x = probe.offsetLeft - ta.scrollLeft;
  mirror.textContent = '';
  return { x, y: y + (lineAt(lineStarts(ta.value), offset) - 1) * height - ta.scrollTop };
}

/** Puts `text` in place of the selection and runs the input handling of the text area. */
export function insertText(ta: HTMLTextAreaElement, text: string): void {
  // Without a selection, to delete it would take the letter before the caret.
  if (ta.readOnly || (text === '' && ta.selectionStart === ta.selectionEnd)) return;
  // Deprecated, but the only way that keeps the undo history of the browser.
  const keeps = document.activeElement === ta && typeof document.execCommand === 'function';
  if (keeps && (text === '' ? document.execCommand('delete') : document.execCommand('insertText', false, text))) return;
  ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
