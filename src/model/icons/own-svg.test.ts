import { describe, expect, it } from 'vitest';
import { ownIconTexts } from 'oak-format/engine/i18n/own-icon.js';
import { speakIn } from '../../i18n/request-lang.js';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { CLEANED_SVGS, EVIL, HOSTILE_SVGS, REFUSED_SVGS } from 'oak-format/engine/test-utils/hostile-svgs.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import { drawnIconName, ownIconSymbol, readOwnIcon, withOwnIcons, withOwnSymbols, type OwnIcon } from 'oak-format/engine/model/icons/own-svg.js';

function good(svg: string): OwnIcon {
  const reading = readOwnIcon(svg);
  if (!reading.ok) throw new Error(reading.reason);
  return reading.icon;
}
const reasonOf = (svg: string): string | undefined => {
  const reading = readOwnIcon(svg);
  return reading.ok ? undefined : reading.reason;
};
const svg = (inside: string, root = 'viewBox="0 0 8 8"'): string => `<svg xmlns="http://www.w3.org/2000/svg" ${root}>${inside}</svg>`;
/** What is inside the group that holds the icon. */
const drawn = (inside: string): string => /^<g [^>]*>(.*)<\/g>$/s.exec(good(svg(inside)).body)?.[1] ?? '';

const PATH = '<path d="M1 1h6v6z"/>';

describe('an own icon', () => {
  it('is made again with its size, its figures and the colour of the icons around it', () => {
    const icon = good(svg(PATH));
    expect(icon).toEqual({ id: icon.id, vb: '0 0 8 8', body: `<g fill="currentColor" stroke="none">${PATH}</g>` });
    expect(ownIconSymbol(icon)).toBe(`<symbol id="${icon.id}" viewBox="0 0 8 8">${icon.body}</symbol>`);
  });

  it('starts in black, as any .svg, when it brings a colour', () => {
    expect(good(svg(`${PATH}<circle cx="4" cy="4" r="2" fill="#F60"/>`)).body).toBe(`<g fill="#000" stroke="none">${PATH}<circle cx="4" cy="4" r="2" fill="#ff6600"/></g>`);
  });

  it('keeps the paint of the root', () => {
    const icon = good(svg('<path d="M5 12h14"/>', 'width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'));
    expect(icon.body).toBe('<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></g>');
  });

  it.each([
    ['viewBox="0,0  24 , 24" width="9" height="9"', '0 0 24 24'],
    ['viewBox="-4 -4 8 8"', '-4 -4 8 8'],
    ['width="32px" height="16"', '0 0 32 16'],
    ['viewBox="0 0 8" width="32" height="16"', '0 0 32 16'],
  ])('takes its size of %s', (root, vb) => {
    expect(good(svg(PATH, root)).vb).toBe(vb);
  });

  it('takes the colours that a browser takes, always as a closed value', () => {
    const colors = { white: '#ffffff', 'RebeccaPurple': '#663399', 'rgb(1, 2, 3)': '#010203', '#abc': '#aabbcc', '#12345678': '#12345678', none: 'none', transparent: 'none', currentColor: 'currentColor' };
    for (const [written, final] of Object.entries(colors)) expect(drawn(`<path fill="${written}" d="M0 0h1"/>`)).toBe(`<path fill="${final}" d="M0 0h1"/>`);
  });

  it('reads the paint of a style, which wins over the attributes', () => {
    expect(drawn('<path d="M0 0h1" fill="#111" style="fill: #222 ;stroke-width:2px;stroke:url(#x);color:red;d:none"/>')).toBe('<path d="M0 0h1" fill="#222222" stroke-width="2" stroke="none"/>');
  });

  it('gives its gradients the mark of the icon, so two icons of a page do not mix theirs', () => {
    const gradient = (color: string): string =>
      svg(`<defs><linearGradient id="a" x1="0%" y1="0" x2="100%" y2="0" gradientTransform="rotate(45, 4 4)" spreadMethod="reflect"><stop offset="0%" stop-color="${color}"/><stop offset="1" style="stop-color:#000;stop-opacity:50%"/></linearGradient></defs><path d="M0 0h8v8z" fill="url('#a')"/>`);
    const icon = good(gradient('#f00'));
    expect(icon.body).toBe(
      `<g fill="#000" stroke="none"><defs><linearGradient id="${icon.id}-0" x1="0%" y1="0" x2="100%" y2="0" gradientTransform="rotate(45 4 4)" spreadMethod="reflect"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#000000" stop-opacity="0.5"/></linearGradient></defs><path d="M0 0h8v8z" fill="url(#${icon.id}-0)"/></g>`,
    );
    expect(good(gradient('#0f0')).body).not.toContain(icon.id);
  });

  it('uses the first of two gradients with the same name, and none for one that is not there', () => {
    const { id, body } = good(svg('<radialGradient id="a" r="50%"><stop stop-color="#111"/></radialGradient><linearGradient id="a"><stop stop-color="#222"/></linearGradient><path d="M0 0h1" fill="url(#a)" stroke="url(#b)"/>'));
    expect(body.match(/Gradient id="[^"]+"/g)).toEqual([`Gradient id="${id}-0"`]);
    expect(body).toContain(`<path d="M0 0h1" fill="url(#${id}-0)" stroke="none"/>`);
  });

  it('keeps the figures and the groups with their numbers', () => {
    const inside =
      '<g transform="translate(1 2) scale(0.5) matrix(1 0 0 1 0 0)" opacity="0.5"><rect x="1" y="1" width="4" height="50%" rx="1"/><ellipse cx="1" cy="2" rx="3" ry="4"/><line x1="0" y1="0" x2="8" y2="8" stroke="#000000" stroke-dasharray="2 1"/><polyline points="0 0 1 1 2 0"/><polygon points="0 0 1 1 2 0" fill-rule="evenodd"/></g>';
    expect(drawn(inside)).toBe(inside);
  });

  it('draws whole lines when the dashes would stop the page', () => {
    const dashed = (r: number, dash: number, times = 1): string => `<circle r="${r}" stroke="#000000" stroke-dasharray="${dash}"/>`.repeat(times);
    expect(drawn(dashed(200, 2, 100))).toBe(dashed(200, 2, 100));
    expect(drawn(dashed(4, 0.001, 100))).toBe('<circle r="4" stroke="#000000"/>'.repeat(100));
    expect(drawn('<path d="M0 0H8" stroke="#000000" stroke-dasharray="0 0"/>')).toBe('<path d="M0 0H8" stroke="#000000" stroke-dasharray="none"/>');
  });

  it('leaves out what does not say how to be drawn', () => {
    expect(drawn(`${PATH}<path/><rect width="4"/><circle r="-1"/><polygon points="0 0 1"/><g/><g><title>A</title></g><defs/>`)).toBe(PATH);
  });

  it('reads what the programs that draw put around', () => {
    const file = `\ufeff<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe & co -->\n<svg version="1.1" id="Capa_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:sodipodi="http://sodipodi.sourceforge.net" x="0px" y="0px"\n\t viewBox="0 0 8 8" style="enable-background:new 0 0 8 8;" xml:space="preserve">\n<metadata><sodipodi:cosa a='1'>Ñandú &amp; 日本</sodipodi:cosa></metadata>\n  ${PATH}\n</svg>\n<!-- fin -->\n`;
    expect(good(file)).toEqual(good(svg(PATH)));
  });

  it('has the mark of its content: the same drawing is the same symbol, and another one is not', () => {
    const { id } = good(svg(PATH));
    expect(id).toMatch(/^oi-[0-9a-f]{16}$/);
    expect(good(svg(`\n<!-- x -->${PATH}`, "viewBox='0 0 8 8' id='otro'")).id).toBe(id);
    const others = [svg(PATH, 'viewBox="0 0 8 9"'), svg('<path d="M1 1h6v7z"/>'), svg(`${PATH}${PATH}`), svg(PATH.replace('/>', ' fill="#000"/>'))];
    expect(new Set([id, ...others.map((other) => good(other).id)]).size).toBe(5);
  });

  it('says why it is not taken in the language of who asks', () => {
    const doctype = `<!DOCTYPE svg>${svg(PATH)}`;
    expect(speakIn('es', () => reasonOf(doctype))).toContain('DOCTYPE: bórrala');
    expect(speakIn('en', () => reasonOf(doctype))).toContain('DOCTYPE line: delete it');
  });

  it.each([
    [() => ownIconTexts().doctype, 'a doctype'],
    [() => ownIconTexts().cdata, 'code in cdata'],
    [() => ownIconTexts().entity, 'an entity with a number'],
    [() => ownIconTexts().backslash, 'a paint with a css escape'],
    [() => ownIconTexts().broken, 'a tag without its end'],
    [() => ownIconTexts().characters, 'half a letter'],
    [() => ownIconTexts().tooDeep(16), 'more levels than the limit'],
    [() => ownIconTexts().tooMany(500), 'more elements than the limit'],
    [() => ownIconTexts().noSize, 'no size'],
    [() => ownIconTexts().nothingLeft, 'only a photo'],
    [() => sceneTexts().iconTooBig(32), 'more bytes than the limit'],
    [() => sceneTexts().iconText, 'html at the root'],
  ])('says %s', (text, name) => {
    expect(reasonOf(REFUSED_SVGS[name] ?? '')).toBe(text());
  });

  it('is taken at the limits', () => {
    expect(reasonOf(svg(`${'<g>'.repeat(15)}${PATH}${'</g>'.repeat(15)}`))).toBeUndefined();
    expect(reasonOf(svg(PATH.repeat(500)))).toBeUndefined();
  });

  it('is an icon without anything when the file has nothing', () => {
    expect(good('<svg viewBox="0 0 1 1"/>')).toMatchObject({ vb: '0 0 1 1', body: '' });
  });
});

const TAGS = 'g|defs|path|rect|circle|ellipse|line|polyline|polygon|linearGradient|radialGradient|stop';
const ATTRIBUTES =
  'd|points|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|fx|fy|width|height|offset|transform|gradientTransform|gradientUnits|spreadMethod|fill|stroke|stop-color|stop-opacity|opacity|fill-opacity|stroke-opacity|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|fill-rule|id';
const VALUE = String.raw`(?:url\(#oi-[0-9a-f]{16}-\d+\)|#[0-9a-f]{3,8}|[a-zA-Z]+|oi-[0-9a-f]{16}-\d+|[\w\s.,+()%-]*)`;
const PIECE = new RegExp(`<(?:${TAGS})(?: (?:${ATTRIBUTES})="${VALUE}")*/?>|</(?:${TAGS})>`, 'g');
const SYMBOL = /^<symbol id="oi-[0-9a-f]{16}" viewBox="-?[\d.e+-]+ -?[\d.e+-]+ [\d.e+-]+ [\d.e+-]+">(.*)<\/symbol>$/;

describe('an .svg of somebody who wants to do harm', () => {
  it('is one of a long list', () => {
    expect(Object.keys(HOSTILE_SVGS).length).toBe(Object.keys(CLEANED_SVGS).length + Object.keys(REFUSED_SVGS).length);
    expect(Object.keys(HOSTILE_SVGS).length).toBeGreaterThanOrEqual(60);
  });

  it.each(Object.entries(CLEANED_SVGS))('is drawn without the harm: %s', (_name, text) => {
    const symbol = ownIconSymbol(good(text));
    expect(SYMBOL.exec(symbol)?.[1]?.replace(PIECE, ''), symbol.slice(0, 400)).toBe('');
    expect(symbol).not.toMatch(/oakHit|evil|script|javascript|data:|http|@import|\bon[a-z]+=|href|style=|class=/i);
    expect(symbol.length).toBeLessThan(2 * text.length + 200);
  });

  it.each(Object.entries(REFUSED_SVGS))('is refused whole: %s', (_name, text) => {
    const reason = reasonOf(text);
    expect(reason).toBeDefined();
    expect(reason).not.toMatch(/evil|oakHit|undefined/);
  });

  it('is read in a time that grows with its length and no more', () => {
    const long = 32 * 1024;
    const fill = (unit: string, around: (text: string) => string): string => around(unit.repeat(Math.floor((long - around('').length) / unit.length)));
    const texts = [
      fill(' ', (t) => svg(`<g ${t}x`)),
      fill('a', (t) => svg(`<${t}`)),
      fill('a', (t) => svg(`<g ${t}`)),
      fill('a:', (t) => svg(`<g ${t}="1"/>`)),
      fill('<', (t) => svg(t)),
      fill('<g ', (t) => svg(t)),
      fill('&amp;', (t) => svg(`<g x="${t}&"/>`)),
      fill('9', (t) => svg(`<path stroke-width="${t}x" d="M0 0"/>`)),
      fill('1 ', (t) => svg(`<path stroke-dasharray="${t}x" d="M0 0"/>`)),
      fill('1e', (t) => svg(`<polygon points="${t}"/>`)),
      fill('.', (t) => svg(`<path d="M${t}"/>`)),
      fill('scale(1)  ', (t) => svg(`<g transform="${t}x">${PATH}</g>`)),
      fill('a', (t) => svg(`<g transform="${t}">${PATH}</g>`)),
      fill('scale(', (t) => svg(`<g transform="${t}">${PATH}</g>`)),
      fill(' ', (t) => svg(`<path fill="url(${t}#a" d="M0 0"/>`)),
      fill(', ', (t) => svg(`<path fill="rgb(1${t}" d="M0 0"/>`)),
      fill(';:', (t) => svg(`<path style="${t}" d="M0 0"/>`)),
      fill('<!--', (t) => svg(t)),
      fill('<?', (t) => svg(t)),
      fill('<a>', (t) => svg(t)),
    ];
    for (const text of texts) {
      const start = performance.now();
      readOwnIcon(text);
      expect(performance.now() - start, text.slice(0, 120)).toBeLessThan(300);
    }
  });
});

const icons = { caja: svg(PATH), igual: svg(`${PATH} `), roto: `<!DOCTYPE svg>${svg(PATH)}`, otra: svg('<rect width="8" height="8" fill="#f60"/>') };
const specOf = (raw: Record<string, unknown>): DiagramSpec => readDiagram({ format: 2, icons, ...raw }).spec;
const arch = (nodes: unknown[], more = {}): DiagramSpec => specOf({ type: 'architecture', nodes, edges: [], ...more });
const usesIn = (text: string): string[] => [...text.matchAll(/<use href="#(oi-[^"]+)"/g)].map((m) => m[1] ?? '');
const symbolsIn = (text: string): string[] => [...text.matchAll(/<symbol id="(oi-[^"]+)"/g)].map((m) => m[1] ?? '');

describe('own:name', () => {
  const caja = good(icons.caja);
  const otra = good(icons.otra);

  it('is drawn with the mark of its content', () => {
    expect(drawnIconName('own:caja', icons)).toBe(`own:${caja.id}`);
    expect(drawnIconName('own:igual', icons)).toBe(`own:${caja.id}`);
    expect(drawnIconName('db', icons)).toBe('db');
    for (const name of ['own:nada', 'own:roto', 'own:constructor']) expect(drawnIconName(name, icons), name).toBeUndefined();
    expect(drawnIconName('own:caja', undefined)).toBeUndefined();
  });

  it('is one symbol for all the boxes that use it, drawn as the icon of a library', async () => {
    const spec = arch([{ id: 'a', title: 'A', icon: 'own:caja' }, { id: 'b', title: 'B', icon: 'own:igual' }, { id: 'c', title: 'C', icon: 'own:otra' }, { id: 'd', title: 'D' }]);
    const { svg: out } = await renderDiagram(spec);
    expect(usesIn(out)).toEqual([caja.id, caja.id, otra.id]);
    expect(symbolsIn(out)).toEqual([caja.id, otra.id]);
    expect(out).toContain(ownIconSymbol(caja));
    expect(out).not.toMatch(/ic-tile|own:/);
  });

  it('is drawn in a free shape, in a mindmap and in a sequence', async () => {
    const shape = { id: 's', kind: 'icon', icon: 'own:otra', x: 0, y: 300, width: 40, height: 40 };
    expect(usesIn((await renderDiagram(arch([{ id: 'a', title: 'A' }], { shapes: [shape] }))).svg)).toEqual([otra.id]);
    const mind = specOf({ type: 'mindmap', root: { label: 'A', children: [{ label: 'B', icon: 'own:caja' }] } });
    expect(usesIn((await renderDiagram(mind)).svg)).toEqual([caja.id]);
    const sequence = specOf({ type: 'sequence', participants: [{ id: 'a', label: 'A', icon: 'own:caja' }, { id: 'b', label: 'B' }], steps: [{ from: 'a', to: 'b', label: 'x' }] });
    expect(symbolsIn((await renderDiagram(sequence)).svg)).toEqual([caja.id]);
  });

  it.each(['own:nada', 'own:roto'])('leaves the box as one without an icon: %s', async (icon) => {
    const { svg: out } = await renderDiagram(arch([{ id: 'a', title: 'A', icon }]));
    expect(out).toBe((await renderDiagram(arch([{ id: 'a', title: 'A' }]))).svg);
  });

  it('costs nothing to a diagram that does not use it', async () => {
    const spec = arch([{ id: 'a', title: 'A', icon: 'db' }]);
    expect(withOwnIcons(spec)).toBe(spec);
    const text = '<svg><use href="#i-db"/></svg>';
    expect(withOwnSymbols(text, icons)).toBe(text);
    expect(withOwnSymbols(text, undefined)).toBe(text);
  });

  it('changes only what it has to change', () => {
    const spec = arch([{ id: 'a', title: 'own:caja', icon: 'own:caja' }, { id: 'b', title: 'B', icon: 'db' }], { packets: { p: { icon: 'own:caja' } } });
    const out = withOwnIcons(spec);
    if (spec.type !== 'architecture' || out.type !== 'architecture') throw new Error('not an architecture');
    expect(out.nodes[0]).toMatchObject({ title: 'own:caja', icon: `own:${caja.id}` });
    expect(out.nodes[1]).toBe(spec.nodes[1]);
    expect(out.packets).toBe(spec.packets);
    expect(spec.nodes[0]?.icon).toBe('own:caja');
  });

  it('puts each symbol once, also when something is added after', () => {
    const once = withOwnSymbols(`<svg><use href="#${caja.id}"/></svg>`, icons);
    expect(symbolsIn(once)).toEqual([caja.id]);
    expect(withOwnSymbols(once, icons)).toBe(once);
    const packet = once.replace('</svg>', `<use href="#${otra.id}"/></svg>`);
    expect(symbolsIn(withOwnSymbols(packet, icons))).toEqual([caja.id, otra.id]);
  });

  it('writes nothing of a hostile icon in the drawing', async () => {
    const hostile = Object.entries(CLEANED_SVGS);
    for (let i = 0; i < hostile.length; i += 10) {
      const some = hostile.slice(i, i + 10).map(([, text], n) => [`i${n}`, text]);
      const { svg: out } = await renderDiagram(arch(some.map(([key]) => ({ id: key, title: 'X', icon: `own:${key}` })), { icons: Object.fromEntries(some) }));
      expect(symbolsIn(out).length).toBeGreaterThan(0);
      expect(out).not.toMatch(/oakHit|script|javascript/i);
      expect(out).not.toContain(EVIL);
    }
  });
});
