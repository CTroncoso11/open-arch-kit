import { applyTextEdits } from 'oak-sync';
import { analyze } from 'oak-format/engine/analysis/analyze.js';
import { describe, expect, it } from 'vitest';
import { colorAt, colorText, namedColor, type ColorAt } from './color-at';

const TEXT = `architecture right format 3
color marca #c33c00
color sombra "#1d5b9480"

web "Tienda" [tech: react, fill: marca]
api "Servidor" [fill: #1D5B94, stroke: marca]
db "Datos" [fill: "teal"]
web -> api : pide [color: marca]
`;

const at = (text: string, word: string, from = 0): ColorAt | undefined => colorAt(text, text.indexOf(word, from) + 1);
const known = (text: string, word: string, from = 0): ColorAt => {
  const found = at(text, word, from);
  if (!found) throw new Error(`No hay color en ${word}`);
  return found;
};
const slice = (text: string, { from, to }: { from: number; to: number }): string => text.slice(from, to);
const isClean = (text: string): boolean => analyze(text).problems.length === 0;

describe('colorAt', () => {
  it('finds a hex, a name with its definition and a name of the palette', () => {
    const hex = known(TEXT, '#1D5B94,');
    expect(slice(TEXT, hex)).toBe('#1D5B94');
    expect(hex).toMatchObject({ hex: '#1D5B94', isQuoted: false, uses: 0, takesAlpha: true, takesNames: true, canName: true });
    expect(hex.name).toBeUndefined();

    const name = known(TEXT, 'marca]');
    expect(name).toMatchObject({ hex: '#c33c00', name: 'marca', uses: 3, takesAlpha: true, canName: false });
    expect(name.definition && slice(TEXT, name.definition)).toBe('#c33c00');

    const palette = known(TEXT, '"teal"');
    expect(palette).toMatchObject({ hex: '#0b4f59', isQuoted: true, canName: true });
    expect(palette.name).toBeUndefined();
    expect(slice(TEXT, palette)).toBe('teal');
  });

  it('finds the colour in the line that names it', () => {
    expect(known(TEXT, '#c33c00')).toMatchObject({ defines: 'marca', uses: 3, takesAlpha: true, takesNames: false, canName: false });
    const quoted = known(TEXT, '#1d5b9480');
    expect(quoted).toMatchObject({ defines: 'sombra', uses: 0, isQuoted: true });
    expect(slice(TEXT, quoted)).toBe('#1d5b9480');
  });

  it('knows where transparency goes, and says the colours of the file', () => {
    const line = known(TEXT, 'marca', TEXT.indexOf('color: marca') + 5);
    expect(line).toMatchObject({ name: 'marca', takesAlpha: false, takesNames: true });
    expect(line.colors).toEqual({ marca: '#c33c00', sombra: '#1d5b9480' });
  });

  it('says nothing where there is no colour', () => {
    for (const word of ['Tienda', 'react', 'fill', 'architecture', 'pide']) expect(at(TEXT, word)).toBeUndefined();
    expect(at('flow right format 3\na "#c33c00"\n', '#c33')).toBeUndefined();
    expect(colorAt('', 0)).toBeUndefined();
  });

  it('a page uses its own colour before the shared one', () => {
    const text = `pages [format: 3]
color marca #c33c00
page a "A"
  architecture right
  color marca #0b4f59
  x "X" [fill: marca]
page b "B"
  architecture right
  y "Y" [fill: marca]
  z "Z" [stroke: marca]
`;
    expect(isClean(text)).toBe(true);
    expect(known(text, 'marca]')).toMatchObject({ hex: '#0b4f59', uses: 1 });
    expect(known(text, 'marca]', text.indexOf('page b'))).toMatchObject({ hex: '#c33c00', uses: 2 });
  });

  it('a file without format takes no names', () => {
    const text = 'architecture right\nx "X" [fill: "#c33c00"]\n';
    expect(known(text, '#c33')).toMatchObject({ takesNames: false, canName: false });
  });
});

describe('colorText', () => {
  it('puts quotes only where a # is a comment', () => {
    const inside = known(TEXT, 'marca]');
    expect(colorText(inside, '#112233')).toBe('#112233');
    expect(colorText({ ...inside, needsQuotes: true }, '#112233')).toBe('"#112233"');
    expect(colorText({ ...inside, needsQuotes: true, isQuoted: true }, '#112233')).toBe('#112233');
    expect(colorText({ ...inside, needsQuotes: true }, 'teal')).toBe('teal');
  });
});

describe('namedColor', () => {
  const taken = (text: string, word: string, hex: string): string => {
    const edits = [...(namedColor(text, known(text, word), hex)?.edits ?? [])].sort((a, b) => a.from - b.from);
    return applyTextEdits(text, edits.map(({ from, to, insert }) => ({ index: from, remove: to - from, insert })));
  };

  it('writes the new colour after the others, with a free name', () => {
    const next = taken(TEXT, '#1D5B94,', '#1d5b94');
    expect(next).toContain('color sombra "#1d5b9480"\ncolor marca-2 #1d5b94\n');
    expect(next).toContain('[fill: marca-2, stroke: marca]');
    expect(isClean(next)).toBe(true);
  });

  it('after the first line when there are none, and with the indent of its page', () => {
    expect(taken('flow right format 3\na "A" [fill: #c33c00]\n', '#c33', '#c33c0080')).toBe('flow right format 3\ncolor marca #c33c0080\na "A" [fill: marca]\n');
    const pages = 'pages [format: 3]\npage a "A"\n  flow right\n  x "X" [fill: "#c33c00"]\n';
    const next = taken(pages, '#c33', '#c33c00');
    expect(next).toBe('pages [format: 3]\npage a "A"\n  flow right\n  color marca #c33c00\n  x "X" [fill: "marca"]\n');
    expect(isClean(next)).toBe(true);
  });
});
