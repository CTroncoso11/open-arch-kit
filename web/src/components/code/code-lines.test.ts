import { describe, expect, it } from 'vitest';
import { codeLines, escapeHtml, gutterLines, type WrongPiece } from './code-lines';
import { textTones } from './highlight';

const read = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const OAK = `flow right format 3
color marca "#c33c00"
motion late 600ms
  at 50% [scale: 1.2, fill: "#fde8e8"]
a "A < B & C" [class: critico, fill: marca] # nota
a -> b : "va"
body x json """
{ "id": 1 }
"""`;

const linesOf = (text: string, wrong = new Map<number, WrongPiece[]>()): string[] => codeLines(text.split('\n'), textTones(text, 'oak'), wrong);

describe('the lines of the code', () => {
  it('keep every letter, so that the caret is where the text is', () => {
    expect(linesOf(OAK).map(read).join('')).toBe(`${OAK}\n`);
    const wrong = new Map([[5, [{ from: 21, to: 28, kind: 'error' as const }]]]);
    expect(linesOf(OAK, wrong).map(read).join('')).toBe(`${OAK}\n`);
  });

  it('underline a colour with itself', () => {
    const [, brand, , point] = linesOf(OAK);
    expect(brand).toContain('--hue:#c33c00');
    expect(point).toContain('--hue:#fde8e8');
  });

  it('mark only the wrong word, with the colours of its pieces inside', () => {
    const line = 'a "A" [class: critco]';
    const from = line.indexOf('critco');
    const [html = ''] = linesOf(line, new Map([[1, [{ from, to: from + 6, kind: 'error' }]]]));
    const mark = /<span class="[^"]*decoration-wavy[^"]*">(.*?)<\/span><\/span>|<span class="[^"]*decoration-wavy[^"]*">([^<]*)<\/span>/.exec(html);
    expect(read(mark?.[0] ?? '')).toBe('critco');
    expect(html.match(/decoration-wavy/g)).toHaveLength(1);
  });

  it('two marks over the same letters do not write them twice', () => {
    const wrong = new Map([[1, [{ from: 0, to: 4, kind: 'error' as const }, { from: 2, to: 6, kind: 'notice' as const }]]]);
    expect(linesOf('abcdefg', wrong).map(read)).toEqual(['abcdefg\n']);
  });

  it('the text of a file cannot become markup', () => {
    expect(escapeHtml('<b a="1">&')).toBe('&lt;b a=&quot;1&quot;&gt;&amp;');
    expect(linesOf('note "<img src=x>"')[0]).not.toContain('<img');
  });

  it('the gutter says what is wrong in a line', () => {
    const [one, two] = gutterLines(2, new Map([[1, { kind: 'error', message: '<x>' }]]));
    expect(one).toContain('title="&lt;x&gt;"');
    expect(two).toBe('<div>2</div>');
  });
});
