import type { Fix } from 'oak-format/engine/analysis/types.js';
import { factsOf, fresh, hasLook } from 'oak-format/engine/analysis/suggest/facts.js';
import { areaOf } from 'oak-format/engine/analysis/suggest/keys.js';
import { isTooNew } from 'oak-format/engine/analysis/suggest/newer.js';
import { outlineOf, type Visit } from 'oak-format/engine/analysis/suggest/outline.js';
import { spotAt } from 'oak-format/engine/analysis/suggest/spot.js';
import { tonesOf } from 'oak-format/engine/analysis/tones.js';
import { suggestTexts } from 'oak-format/engine/i18n/suggest.js';
import { PAINT_KEYS } from 'oak-format/engine/model/look/resolve.js';
import { takesAlpha } from 'oak-format/engine/model/look/table.js';
import { isHexColor, isPaletteName, PALETTE } from 'oak-format/engine/specs/color.js';
import { lineAt, lineStarts } from './text-lines';

export interface TextRange {
  from: number;
  to: number;
}

/** A colour that is written in the text, without its quotes. */
export interface ColorAt extends TextRange {
  hex: string;
  isQuoted: boolean;
  /** The colour of the file that it names. */
  name?: string;
  /** Where the hex of that name is. */
  definition?: TextRange;
  /** The name that this line gives to the colour. */
  defines?: string;
  /** How many places use the name. */
  uses: number;
  takesAlpha: boolean;
  /** The name of a colour can go here. */
  takesNames: boolean;
  /** Out of brackets, a `#` starts a comment. */
  needsQuotes: boolean;
  /** The file can give a name to this colour. */
  canName: boolean;
  /** The colours of the file that go here, by their names. */
  colors: Readonly<Record<string, string>>;
}

const isColorLine = ({ kind }: Visit): boolean => kind === 'color';
const nameIn = ({ line }: Visit): string | undefined => line.tokens[1]?.value;

/** The line that gives its colour to a name in a page: its own one, or the one that all of them share. The last one counts. */
function definitionOf(lines: readonly Visit[], name: string, page: number | undefined): Visit | undefined {
  const own = lines.filter((visit) => nameIn(visit) === name && isHexColor(visit.line.tokens[2]?.value));
  return own.filter(({ env }) => env.page === page).at(-1) ?? own.filter(({ env }) => env.page === undefined).at(-1);
}

const unquoted = (raw: string, from: number, to: number): TextRange => (raw[from] === '"' ? { from: from + 1, to: to > from + 1 && raw[to - 1] === '"' ? to - 1 : to } : { from, to });

function rangeOf({ line }: Visit, starts: readonly number[]): TextRange | undefined {
  const value = line.tokens[2];
  const start = starts[line.no - 1];
  if (!value || start === undefined) return undefined;
  const { from, to } = unquoted(line.raw, value.start, value.end);
  return { from: start + from, to: start + to };
}

function usesOf(text: string, visits: readonly Visit[], definition: Visit, name: string): number {
  const tones = tonesOf(text);
  const lines = visits.filter(isColorLine);
  return visits.reduce((sum, { line, env }) => {
    if (definitionOf(lines, name, env.page) !== definition) return sum;
    const own = tones[line.no - 1]?.filter(({ from, to, color }) => {
      const range = unquoted(line.raw, from, to);
      return color !== undefined && line.raw.slice(range.from, range.to) === name;
    });
    return sum + (own?.length ?? 0);
  }, 0);
}

/** The colour whose letters touch an offset of a `.oak` text, both ends included. Undefined where there is none, or where it is only a text. */
export function colorAt(text: string, offset: number): ColorAt | undefined {
  const starts = lineStarts(text);
  const no = lineAt(starts, offset);
  const start = starts[no - 1] ?? 0;
  const col = offset - start;
  const tones = tonesOf(text)[no - 1] ?? [];
  const index = tones.findIndex(({ from, to, color }) => color !== undefined && from <= col && col <= to);
  const tone = tones[index];
  if (tone?.color === undefined) return undefined;
  const visits = outlineOf(text);
  const visit = visits.find(({ line }) => line.no === no);
  const spot = spotAt(text, start + tone.from);
  if (!visit || !spot) return undefined;

  const { raw } = visit.line;
  const range = unquoted(raw, tone.from, tone.to);
  const value = raw.slice(range.from, range.to);
  const isDefinition = isColorLine(visit);
  const keyTone = tones.slice(0, index).findLast(({ tone: kind }) => kind === 'key');
  const key = keyTone && raw.slice(keyTone.from, keyTone.to);
  if (!isDefinition && key === undefined) return undefined;

  const facts = factsOf(text, spot);
  const area = areaOf(spot.kind, spot.before);
  const isPaint = !isDefinition && PAINT_KEYS.some((known) => known === key);
  const definition = isDefinition || isHexColor(value) || isPaletteName(value) ? undefined : definitionOf(visits.filter(isColorLine), value, visit.env.page);
  const defined = definition && rangeOf(definition, starts);
  const defines = isDefinition ? nameIn(visit) : undefined;
  const own = isDefinition ? visit : definition;
  const name = defined ? value : defines;
  return {
    from: start + range.from,
    to: start + range.to,
    hex: tone.color,
    isQuoted: range.from !== tone.from,
    ...(defined ? { name: value, definition: defined } : {}),
    ...(defines === undefined ? {} : { defines }),
    uses: own && name !== undefined ? usesOf(text, visits, own, name) : 0,
    takesAlpha: isDefinition || (key !== undefined && takesAlpha(key)),
    takesNames: isPaint && key !== undefined && !isTooNew(facts, area, key, 'teal'),
    needsQuotes: !isDefinition && !raw.slice(0, range.from).includes('['),
    canName: isPaint && definition === undefined && hasLook(facts),
    colors: facts.defs.colors,
  };
}

/** How a colour is written in the place of another one. */
export const colorText = ({ isQuoted, needsQuotes }: ColorAt, value: string): string => (!isQuoted && needsQuotes && isHexColor(value) ? `"${value}"` : value);

/** Gives a name to a colour, and writes it in the place where the colour was. The new line goes after the colours of the file, or after its first line. */
export function namedColor(text: string, at: ColorAt, hex: string): Extract<Fix, { kind: 'create' }> | undefined {
  const visits = outlineOf(text);
  const starts = lineStarts(text);
  const page = visits.find(({ line }) => line.no === lineAt(starts, at.from))?.env.page;
  const lines = visits.filter(isColorLine);
  const seen = lines.filter(({ env }) => env.page === page);
  const after = (seen.length > 0 ? seen : lines.filter(({ env }) => env.page === undefined)).at(-1) ?? visits.find(({ kind, env }) => kind === 'head' && env.page === page);
  if (!after) return undefined;
  const { no, raw } = after.line;
  const name = fresh(suggestTexts().samples.color, [...lines.flatMap((line) => nameIn(line) ?? []), ...Object.keys(PALETTE)]);
  const end = (starts[no - 1] ?? 0) + raw.length;
  const indent = /^\s*/.exec(raw)?.[0] ?? '';
  const edits = [
    { from: end, to: end, insert: `\n${indent}color ${name} ${hex}` },
    { from: at.from, to: at.to, insert: name },
  ];
  return { kind: 'create', what: 'color', name, edits };
}
