import { tonesOf } from 'oak-format/engine/analysis/tones.js';
import type { Tone, ToneToken } from 'oak-format/engine/analysis/types.js';

/** json: full JSON colouring; oak: the .oak language, as its reader sees it; plain: imported formats (Mermaid, D2, Structurizr), comments/strings/arrows only. */
export type CodeMode = 'json' | 'oak' | 'plain';

const JSON_TOKEN = /("(?:[^"\\]|\\.)*"?)(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;
const PLAIN_TOKEN = /(%%.*$|\/\/.*$|(?<![\w:])#.*$)|("(?:[^"\\]|\\.)*"?)|(<?-{1,3}[>x]{1,2}|<-{1,3}|-{2,}|={2,}>?|-\.+->?|\.\.>?)/g;
const PLAIN_TONES: readonly Tone[] = ['comment', 'string', 'arrow'];

function jsonTones(line: string): ToneToken[] {
  return [...line.matchAll(JSON_TOKEN)].flatMap((found): ToneToken[] => {
    const [whole, text, colon, number, literal] = found;
    const from = found.index;
    const to = from + whole.length;
    if (text === undefined) return [{ from, to, tone: number !== undefined ? 'number' : literal !== undefined ? 'value' : 'punct' }];
    if (colon === undefined) return [{ from, to, tone: 'string' }];
    return [
      { from, to: from + text.length, tone: 'key' },
      { from: to - 1, to, tone: 'punct' },
    ];
  });
}

function plainTones(line: string): ToneToken[] {
  return [...line.matchAll(PLAIN_TOKEN)].map((found) => ({
    from: found.index,
    to: found.index + found[0].length,
    tone: PLAIN_TONES[found.slice(1).findIndex((group) => group !== undefined)] ?? 'punct',
  }));
}

const READ: Record<Exclude<CodeMode, 'oak'>, (line: string) => ToneToken[]> = { json: jsonTones, plain: plainTones };
const CACHE_LIMIT = 20_000;
const known = new Map<string, ToneToken[]>();

function lineTones(line: string, mode: Exclude<CodeMode, 'oak'>): ToneToken[] {
  const key = `${mode} ${line}`;
  const hit = known.get(key);
  if (hit) return hit;
  const tones = READ[mode](line);
  if (known.size >= CACHE_LIMIT) known.clear();
  known.set(key, tones);
  return tones;
}

/** The colour of each piece of a text, line by line. The list of a line that did not change is the same object. */
export const textTones = (text: string, mode: CodeMode): readonly (readonly ToneToken[])[] => (mode === 'oak' ? tonesOf(text) : text.split('\n').map((line) => lineTones(line, mode)));
