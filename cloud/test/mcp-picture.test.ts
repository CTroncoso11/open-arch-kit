import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import type { RenderedDiagram } from 'oak-format/engine/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDoc } from '../../src/doc-text.js';
import { noFileRefs } from '../../src/diagram-ref.js';
import { openText } from '../../src/mcp/all-problems.js';
import { svgBoxes } from '../../src/mcp/boxes.js';
import { checkDoc } from '../../src/mcp/document.js';
import { limitDrawings } from '../../src/mcp/draw-limit.js';
import { drawingFor, type Look, type LookOptions } from '../../src/mcp/look-drawing.js';
import { asObject } from '../../src/mcp/room-edit.js';
import { TEMPLATES } from '../../src/templates.js';
import { lookWithoutBrowser } from '../src/mcp/look.js';
import { MAX_PNG_BYTES, pictureOf } from '../src/mcp/picture.js';
import { plainSvg } from '../src/mcp/plain-svg.js';
import { FLOW } from './helpers.js';

const drawn = async (spec: unknown): Promise<RenderedDiagram> => renderDiagram(parseDiagram(spec));
const svg = (css: string, body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" class="top"><style>${css}</style>${body}</svg>`;
const styleOf = (out: string, id: string): string | undefined => new RegExp(`id="${id}"[^>]*style="([^"]*)"|style="([^"]*)"[^>]*id="${id}"`).exec(out)?.slice(1).find(Boolean);

describe('a drawing without its style sheet', () => {
  it('gives each element the value that wins', () => {
    const css = ':root{--ink:#111}.dark{--ink:#eee}.top .a{fill:var(--ink)}.a.b{fill:red}g :where(#c){fill:blue}.x{stroke:red!important}#d{stroke:green}';
    const out = plainSvg(svg(css, '<rect id="a" class="a"/><g class="dark"><rect id="b" class="a"/><rect id="c" class="a"/></g><rect id="e" class="a b" style="fill:lime"/><rect id="d" class="x"/>'));
    expect(['a', 'b', 'c', 'e', 'd'].map((id) => styleOf(out, id))).toEqual(['fill:#111', 'fill:#eee', 'fill:#eee', 'fill:lime', 'stroke:red']);
  });

  it('knows what a variable says when it is missing, and one that names itself has no value', () => {
    const out = plainSvg(svg('.a{stroke-width:var(--nw, var(--sw, 0));fill:var(--nada)}.b{--x:var(--x);fill:var(--x)}', '<rect id="a" class="a"/><rect id="b" class="b"/>'));
    expect(styleOf(out, 'a')).toBe('stroke-width:0');
    expect(styleOf(out, 'b')).toBeUndefined();
  });

  it('writes capitals, and leaves out what depends on a screen', () => {
    const out = plainSvg(svg('.t{text-transform:uppercase}@media (x){.t{fill:red}}@keyframes k{to{fill:red}}.t::after{fill:red}', '<text class="t">año <tspan>&lt;b&gt;</tspan></text>'));
    expect(out).toContain('A&#209;O <tspan>&lt;B&gt;</tspan>');
    expect(out).not.toContain('red');
  });

  it('has no image from outside, nor a script', () => {
    const out = plainSvg(svg('', '<image href="file:///etc/passwd"/><image xlink:href="C:/x.png"/><image href="https://a.example/x.png"/><use href="/etc/x.svg#a"/><script>1</script><image href="data:image/png;base64,AA=="/><use href="#b"/>'));
    expect(out.match(/<(?:image|use|script)[^>]*>/g)).toEqual(['<image href="data:image/png;base64,AA=="/>', '<use href="#b"/>']);
  });

  it.each(TEMPLATES.map((template) => [template.id, template] as const))('has nothing left to work out: %s', async (_id, { content, format }) => {
    const { svg: drawing } = await drawn(loadDoc(content, `x.${format}`, format).data);
    for (const theme of ['light', 'dark', 'print'] as const) expect(plainSvg(standaloneSvg(drawing, { theme, background: 'solid' }))).not.toMatch(/var\(|<style/);
  });
});

const chain = (count: number, aspect?: number): { nodes: object[]; edges: object[] } & Record<string, unknown> => {
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, label: `Paso número ${i}` }));
  return { type: 'flow', nodes, edges: nodes.slice(1).map(({ id }, i) => ({ from: `n${i}`, to: id })), ...(aspect !== undefined && { aspect }) };
};
const tables = (count: number, columns: number): object => ({
  type: 'er',
  entities: Array.from({ length: count }, (_, i) => ({ id: `t${i}`, name: `tabla_${i}`, columns: Array.from({ length: columns }, (_c, j) => ({ name: `columna_${j}`, type: 'varchar(50)' })) })),
  relations: Array.from({ length: count - 1 }, (_, i) => ({ from: `t${Math.floor(i / 3)}`, to: `t${i + 1}`, label: 'tiene' })),
});
const sizeOf = (png: Buffer): [number, number] => [png.readUInt32BE(16), png.readUInt32BE(20)];
const look = (doc: object, options: LookOptions = {}): Promise<Look> => lookWithoutBrowser(asObject(doc), 'x', options);

describe('the picture of a drawing', () => {
  it.each([
    ['many steps in a square', chain(1000, 1)],
    ['tables in a high column', tables(60, 12)],
    ['a long line', chain(400)],
  ])('is a PNG that a client takes: %s', async (_name, doc) => {
    const { png } = await look(doc);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.length).toBeLessThanOrEqual(MAX_PNG_BYTES);
    // A thousand boxes close together weigh more for each pixel, so their image is the smallest.
    expect(Math.max(...sizeOf(png))).toBeGreaterThan(300);
  }, 60_000);

  it('is the same one while the document does not change, and never the one of another document', async () => {
    const first = await look(chain(12));
    expect(await look(chain(12))).toBe(first);
    expect(await look(chain(12), { theme: 'dark' })).not.toBe(first);
    expect(await look(chain(13))).not.toBe(first);
    expect(await lookWithoutBrowser(asObject(chain(12)), 'y', {})).not.toBe(first);
  });

  it('changes with the theme and with the text', async () => {
    const [one, other] = [await drawn(FLOW), await drawn({ ...FLOW, nodes: [{ id: 'a', label: 'Recibir' }, { id: 'b', label: 'Процесс' }, { id: 'c', label: 'Entregar' }] })];
    const pictures = [pictureOf(one, 'light'), pictureOf(one, 'dark'), pictureOf(other, 'light')].map(({ png }) => png.toString('base64'));
    expect(new Set(pictures).size).toBe(3);
  });

  it('says when it is too small to read, and says nothing when it can be read', async () => {
    for (const doc of [tables(20, 10), chain(40)]) expect((await look(doc)).data).toMatchObject({ textReadable: false, scale: expect.any(Number) });
    expect((await look(FLOW)).data).not.toHaveProperty('textReadable');
  }, 60_000);
});

describe('a part of a drawing', () => {
  it('is seen at a size that can be read', async () => {
    const { png, data } = await look(chain(40), { part: ['n20', 'n24'] });
    expect(data).toEqual({ type: 'flow', width: 944, height: 80, part: ['n20', 'n24'], whole: { width: 7004, height: 80 } });
    expect(sizeOf(png)[0]).toBeGreaterThan(1500);
  });

  it('names the boxes there are when it is not one of them', async () => {
    await expect(look(FLOW, { part: ['a', 'zeta'] })).rejects.toThrow(/"zeta".*a, b, c/);
  });

  it('keeps the arrow of a line that comes from far, and leaves out what is not seen', async () => {
    const line = chain(40);
    const { rendered } = await drawingFor(asObject({ ...line, edges: [...line.edges, { from: 'n0', to: 'n39' }] }), 'x', { part: ['n39'] });
    const out = plainSvg(standaloneSvg(rendered.svg, { background: 'solid' }), true).replace(/<defs>[\s\S]*?<\/defs>/g, '');
    expect(out).toContain('Paso n&#250;mero 39');
    expect(out).not.toMatch(/Paso n&#250;mero 1</);
    expect(out.match(/marker-end:url/g)).toHaveLength(2);
  });

  // resvg ends the process when something with a shadow, an opacity or an arrow is far from the image.
  it.each(TEMPLATES.map((template) => [template.id, template] as const))('is painted for any box of any drawing: %s', async (_id, { content, format }) => {
    const { data } = loadDoc(content, `x.${format}`, format);
    const { svg: drawing } = await drawn(data);
    for (const id of Object.keys(svgBoxes(drawing))) {
      for (const theme of ['light', 'dark', 'print'] as const) {
        const { png } = await look(asObject(data), { part: [id], theme });
        expect(png.length, id).toBeGreaterThan(100);
      }
    }
  }, 60_000);

  it('is painted in the middle of a large drawing with things of every kind around', async () => {
    const looks = [{ opacity: 0.3 }, { shadow: 'deep' }, { opacity: 0.5, shadow: 'soft' }, {}];
    const { nodes, edges } = chain(120);
    const doc = { type: 'flow', format: 3, nodes: nodes.map((node, i) => ({ ...node, ...looks[i % looks.length] })), edges: edges.map((edge, i) => ({ ...edge, ...(i % 2 === 0 && { opacity: 0.4 }) })) };
    for (const id of ['n0', 'n60', 'n119']) expect(sizeOf((await look(doc, { part: [id] })).png)[0]).toBeGreaterThan(300);
  }, 60_000);
});

describe('a drawing that is too big', () => {
  afterEach(() => limitDrawings(Infinity));

  it('is refused before it is drawn, with how to divide it', async () => {
    limitDrawings(100);
    await expect(look(chain(60))).rejects.toThrow(/120 pieces.*up to 100.*pages/);
    const pages = { type: 'pages', pages: [chain(40), chain(40), chain(60)].map((diagram, i) => ({ id: `p${i}`, name: `P${i}`, diagram })) };
    await expect(look(pages)).resolves.toBeDefined();
    await expect(look(pages, { page: 'p2' })).rejects.toThrow(/pieces/);
    await expect(checkDoc(openText(JSON.stringify(chain(60)), 'x.json'), noFileRefs)).rejects.toThrow(/pieces/);
  });
});
