// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { labelTexts, measureLook, screenRect, TextMask } from './inplace';

interface Geo {
  x: number;
  y: number;
  width: number;
  height: number;
}

function sheet(body: string, geo: Record<string, Geo> = {}): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="flow">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  for (const [id, g] of Object.entries(geo)) {
    const el = svg.querySelector(`#${id}`);
    if (el) Object.defineProperty(el, 'getBBox', { value: () => g });
  }
  return svg;
}

const texts = (svg: SVGSVGElement): SVGTextElement[] => [...svg.querySelectorAll<SVGTextElement>('text')];
const BOX = { x: 0, y: 0, w: 200, h: 100 };

describe('inline editor in place', () => {
  it('finds the lines that spell the label, wrapped or not, and skips the other texts of the element', () => {
    const svg = sheet('<text>«entidad»</text><text>Validar</text><text>pago con</text><text>tarjeta</text><text>sub</text>');
    expect(labelTexts(texts(svg), 'Validar pago con tarjeta').map((t) => t.textContent)).toEqual(['Validar', 'pago con', 'tarjeta']);
    expect(labelTexts(texts(svg), 'Validar\npago con tarjeta')).toHaveLength(3);
    expect(labelTexts(texts(svg), 'Otro')).toEqual([]);
    expect(labelTexts(texts(svg), '')).toEqual([]);
  });

  it('lays the editor on the exact screen box, with no minimum size', () => {
    const svg = sheet('');
    Object.defineProperty(svg, 'getScreenCTM', { value: () => ({ a: 0.25, b: 0, c: 0, d: 0.25, e: 30, f: 40 }) });
    expect(screenRect(svg, { x: 40, y: 20, w: 100, h: 40 })).toEqual({ rect: { left: 40, top: 45, width: 25, height: 10 }, zoom: 0.25 });
  });

  it('reads the alignment from where the lines sit: centred block, right and bottom block, one anchor shared by several lines', () => {
    const centred = sheet('<text id="t">Hola</text>', { t: { x: 80, y: 42, width: 40, height: 16 } });
    expect(measureLook(centred, texts(centred), BOX, {})).toMatchObject({ align: 'center', valign: 'middle', inset: { top: 0, right: 0, bottom: 0, left: 0 } });
    const corner = sheet('<text id="t" style="font-size:11.5px">Hola</text>', { t: { x: 150, y: 80, width: 40, height: 14 } });
    expect(measureLook(corner, texts(corner), BOX, {})).toMatchObject({ align: 'right', valign: 'bottom', inset: { right: 10, left: 10, bottom: 6 - (11.5 * 1.25 - 14) / 2 } });
    const wide = sheet('<text id="a" x="12" y="20">uno dos tres cuatro</text><text id="b" x="12" y="34">cinco</text>', {
      a: { x: 12, y: 9, width: 176, height: 14 },
      b: { x: 12, y: 23, width: 30, height: 14 },
    });
    expect(measureLook(wide, texts(wide), BOX, {})).toMatchObject({ align: 'left', lineHeight: 14, inset: { left: 12, right: 12 } });
  });

  it('keeps the alignment the spec sets and, with no text drawn yet, its font and colour', () => {
    const svg = sheet('');
    expect(measureLook(svg, [], BOX, { align: 'right', valign: 'top', font: 'serif', textColor: '#7c3aed', fontSize: 20 })).toMatchObject({
      family: "Georgia,'Times New Roman',serif",
      color: '#7c3aed',
      size: 20,
      lineHeight: 25,
      align: 'right',
      valign: 'top',
    });
  });

  it('keeps the halo an edge label draws under its glyphs', () => {
    const svg = sheet('<text style="stroke:#ffffff;stroke-width:3.2px;paint-order:stroke">sí</text>');
    expect(measureLook(svg, texts(svg), BOX, {}).halo).toMatchObject({ width: 3.2 });
    const plain = sheet('<text>sí</text>');
    expect(measureLook(plain, texts(plain), BOX, {}).halo).toBeUndefined();
  });

  it('hides only the given lines and puts them back, also when other lines are hidden instead', () => {
    const svg = sheet('<text>a</text><text>b</text><text>c</text>');
    const [a, b, c] = texts(svg);
    const mask = new TextMask();
    mask.hide([a, b].filter((t): t is SVGTextElement => t !== undefined));
    expect(texts(svg).map((t) => t.style.visibility)).toEqual(['hidden', 'hidden', '']);
    mask.hide([c].filter((t): t is SVGTextElement => t !== undefined));
    expect(texts(svg).map((t) => t.style.visibility)).toEqual(['', '', 'hidden']);
    mask.show();
    expect(texts(svg).map((t) => t.style.visibility)).toEqual(['', '', '']);
  });

  it('fades the lines around, and gives each its own opacity back', () => {
    const svg = sheet('<text>a</text><text style="opacity:0.8">b</text><text>c</text>');
    const [a] = texts(svg);
    const mask = new TextMask();
    mask.hide(a ? [a] : [], texts(svg));
    expect(texts(svg).map((t) => [t.style.visibility, t.style.opacity])).toEqual([['hidden', ''], ['', '0.35'], ['', '0.35']]);
    mask.show();
    expect(texts(svg).map((t) => [t.style.visibility, t.style.opacity])).toEqual([['', ''], ['', '0.8'], ['', '']]);
  });

  it('knows the line of a label that was cut', () => {
    const svg = sheet('<text>…</text><text>Payment orches…</text><text>Kotlin</text>');
    expect(labelTexts(texts(svg), 'Payment orchestrator').map((t) => t.textContent)).toEqual(['Payment orches…']);
  });
});
