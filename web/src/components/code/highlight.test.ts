import { describe, expect, it } from 'vitest';
import type { Tone } from 'oak-format/engine/analysis/types.js';
import { textTones, type CodeMode } from './highlight';

/** The words of a line in one tone. */
const words = (line: string, mode: CodeMode, tone: Tone): string[] => (textTones(line, mode)[0] ?? []).filter((one) => one.tone === tone).map(({ from, to }) => line.slice(from, to));

describe('the tones of the code', () => {
  it('JSON has keys, texts, numbers and values', () => {
    const line = '  "id": "a", "n" : -2.5, "ok": true';
    expect(words(line, 'json', 'key')).toEqual(['"id"', '"n"', '"ok"']);
    expect(words(line, 'json', 'string')).toEqual(['"a"']);
    expect(words(line, 'json', 'number')).toEqual(['-2.5']);
    expect(words(line, 'json', 'value')).toEqual(['true']);
    expect(words(line, 'json', 'punct')).toEqual([':', ',', ':', ',', ':']);
  });

  it('an imported format has only comments, texts and arrows', () => {
    const line = 'A["Inicio"] --> B %% fin';
    expect(words(line, 'plain', 'string')).toEqual(['"Inicio"']);
    expect(words(line, 'plain', 'arrow')).toEqual(['-->']);
    expect(words(line, 'plain', 'comment')).toEqual(['%% fin']);
    expect(textTones('classDef a fill:#f9f', 'plain')).toEqual([[]]);
    expect(words('# d2 comment', 'plain', 'comment')).toEqual(['# d2 comment']);
  });

  it('.oak has those of its reader', () => {
    const line = 'entity cliente "Cliente" # tabla';
    expect(words(`er\n${line}`, 'oak', 'keyword')).toEqual(['er']);
    const tones = textTones(`er\n${line}`, 'oak')[1] ?? [];
    expect(tones.map(({ tone, from, to }) => [tone, line.slice(from, to)])).toEqual([
      ['keyword', 'entity'],
      ['id', 'cliente'],
      ['string', '"Cliente"'],
      ['comment', '# tabla'],
    ]);
  });

  it('the line that does not change keeps its list, so it is not painted again', () => {
    for (const mode of ['json', 'plain'] as const) expect(textTones('"a": 1\n"b": 2', mode)[1]).toBe(textTones('"a": 9\n"b": 2', mode)[1]);
    const oak = (label: string): string => `flow right format 3\na "${label}"\nb "B"\n`;
    expect(textTones(oak('Uno'), 'oak')[2]).toBe(textTones(oak('Dos'), 'oak')[2]);
  });
});
