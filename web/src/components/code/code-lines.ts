import type { Tone, ToneToken } from 'oak-format/engine/analysis/types.js';

/** Weights and slants keep the width of each letter, which is what puts the caret on its word. */
const TONE: Record<Tone, string> = {
  keyword: 'font-bold text-packet',
  id: 'font-bold',
  string: 'text-ok-ink',
  key: 'text-table',
  value: 'font-bold text-prop',
  number: 'text-prop',
  arrow: 'font-bold text-brand-dark',
  label: 'text-ok-ink',
  comment: 'text-muted italic',
  punct: 'text-muted',
  raw: 'text-ok-ink',
};
/** The wrong word, and only it. */
const WRONG: Record<WrongKind, string> = {
  error: 'rounded-[4px] bg-risk-soft underline decoration-risk decoration-wavy decoration-[1.6px] underline-offset-[5px] [text-decoration-skip-ink:none]',
  notice: 'rounded-[4px] bg-prop-soft underline decoration-prop decoration-wavy decoration-[1.6px] underline-offset-[5px] [text-decoration-skip-ink:none]',
};
const HUE = 'shadow-[inset_0_-3px_0_var(--hue)]';

export type WrongKind = 'error' | 'notice';

/** A piece of a line to mark, by its offsets in the line. */
export interface WrongPiece {
  from: number;
  to: number;
  kind: WrongKind;
}

export const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => ENTITY[c] ?? c);

/** The pieces of a line between two offsets, each one in its colour. */
function painted(line: string, tones: readonly ToneToken[], start: number, end: number): string {
  let out = '';
  let last = start;
  for (const { from, to, tone, color } of tones) {
    const a = Math.max(from, last);
    const b = Math.min(to, end);
    if (a >= b) continue;
    const hue = color === undefined ? '' : ` ${HUE}" style="--hue:${escapeHtml(color)}`;
    out += `${escapeHtml(line.slice(last, a))}<span class="${TONE[tone]}${hue}">${escapeHtml(line.slice(a, b))}</span>`;
    last = b;
  }
  return out + escapeHtml(line.slice(last, end));
}

/** Where two marks touch the same letters, the first one has them. */
function lineHtml(line: string, tones: readonly ToneToken[], wrong: readonly WrongPiece[]): string {
  let out = '';
  let last = 0;
  for (const { from, to, kind } of [...wrong].sort((a, b) => a.from - b.from)) {
    const a = Math.max(from, last);
    const b = Math.min(to, line.length);
    if (a >= b) continue;
    out += `${painted(line, tones, last, a)}<span class="${WRONG[kind]}">${painted(line, tones, a, b)}</span>`;
    last = b;
  }
  return `<span class="block">${out}${painted(line, tones, last, line.length)}\n</span>`;
}

const made = new WeakMap<readonly ToneToken[], { line: string; html: string }>();

function cleanLine(line: string, tones: readonly ToneToken[]): string {
  const hit = made.get(tones);
  if (hit?.line === line) return hit.html;
  const html = lineHtml(line, tones, []);
  made.set(tones, { line, html });
  return html;
}

const NO_TONES: readonly ToneToken[] = [];

/** `wrong`: the marked pieces of each line, by its number from 1. */
export function codeLines(lines: readonly string[], tones: readonly (readonly ToneToken[])[], wrong: ReadonlyMap<number, readonly WrongPiece[]>): string[] {
  return lines.map((line, i) => {
    const pieces = wrong.get(i + 1);
    const own = tones[i] ?? NO_TONES;
    return pieces ? lineHtml(line, own, pieces) : cleanLine(line, own);
  });
}

const GUTTER_WRONG: Record<WrongKind, string> = { error: 'font-bold text-risk', notice: 'font-bold text-prop' };

/** `wrong`: what is said of each line with a problem. */
export function gutterLines(count: number, wrong: ReadonlyMap<number, { kind: WrongKind; message: string }>): string[] {
  return Array.from({ length: count }, (_, i) => {
    const mark = wrong.get(i + 1);
    return mark ? `<div class="${GUTTER_WRONG[mark.kind]}" title="${escapeHtml(mark.message)}">${i + 1}</div>` : `<div>${i + 1}</div>`;
  });
}
