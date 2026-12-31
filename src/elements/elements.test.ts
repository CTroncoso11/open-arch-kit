import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { isChangedByHand } from 'oak-format/engine/model/four/pack-hash.js';
import { readPack, withPackage, writePack } from 'oak-format/engine/model/four/pack.js';
import type { Parts } from 'oak-format/engine/model/four/parts.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { runCommand } from '../commands/index.js';
import type { CommandCtx } from '../commands/types.js';
import { loadSource } from '../source.js';
import { ARCHITECTURE_ELEMENTS, architecturePack, architectureRef } from './architecture.js';
import { elementDoc, filledParts, isElement, movedPart, newPart, partsIn, partsOfBox, placedPart, portSpot, renamedPart, resizedPart, withFilled } from './element.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-31T10:00:00.000Z', author: { name: 'Agent', agent: true }, unreadable: () => undefined };
const PARTS: Parts = { title: { kind: 'text', at: 'top-left' }, version: { kind: 'text', at: 'top-right', sample: 'v2.1' }, sql: { kind: 'port', side: 'right' } };

describe('the parts of an element', () => {
  it('keep their distance from the place that they stick to', () => {
    expect(movedPart({ kind: 'text', at: 'top-left', x: 12, y: 10 }, { x: 5, y: -3 })).toMatchObject({ x: 17, y: 7 });
    expect(movedPart({ kind: 'text', at: 'bottom-right' }, { x: -4, y: -6 })).toMatchObject({ x: 16, y: 16 });
    expect(movedPart({ kind: 'icon', at: 'center' }, { x: 7, y: 2 })).toMatchObject({ x: 7, y: 2 });
  });
  it('start again from the usual distance in another place', () => {
    expect(placedPart({ kind: 'text', at: 'top-left', x: 80, y: 70, bold: true }, 'bottom')).toEqual({ kind: 'text', at: 'bottom', bold: true });
  });
  it('get a free name and stop at the limits', () => {
    expect(newPart({ text: { kind: 'text' } }, 'text', 'Text')).toMatchObject({ name: 'text-2', part: { sample: 'Text' } });
    const many = (kind: 'port' | 'status', n: number): Parts => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { kind }]));
    expect(newPart(many('port', 16), 'port', '')).toBeUndefined();
    expect(newPart(many('port', 16), 'text', '')).toBeDefined();
    expect(newPart(many('status', 24), 'text', '')).toBeUndefined();
  });
  it('keep their order with a new name', () => {
    expect(Object.keys(renamedPart(PARTS, 'version', 'release'))).toEqual(['title', 'release', 'sql']);
  });
  it('put a port on the nearest side', () => {
    const box = { x: 0, y: 0, w: 200, h: 100 };
    expect(portSpot(box, { x: 198, y: 25 })).toEqual({ side: 'right', along: 0.25 });
    expect(portSpot(box, { x: 100, y: -40 })).toEqual({ side: 'top', along: 0.5 });
    expect(portSpot(box, { x: 900, y: 900 }).along).toBeLessThanOrEqual(0.95);
  });
});

describe('the size of a part', () => {
  it('grows away from the edge that it sticks to, and to both sides in the middle', () => {
    const size = { w: 20, h: 20 };
    expect(resizedPart({ kind: 'figure', figure: 'rect', at: 'top-left' }, size, { x: 10, y: 5 })).toMatchObject({ w: 30, h: 25 });
    expect(resizedPart({ kind: 'figure', figure: 'rect', at: 'bottom-right' }, size, { x: -10, y: -5 })).toMatchObject({ w: 30, h: 25 });
    expect(resizedPart({ kind: 'figure', figure: 'rect', at: 'center' }, size, { x: 10, y: 5 })).toMatchObject({ w: 40, h: 30 });
  });
  it('stops at the least and at the most', () => {
    expect(resizedPart({ kind: 'text' }, { w: 40, h: 12 }, { x: -100, y: 0 })).toMatchObject({ w: 16 });
    expect(resizedPart({ kind: 'status' }, { w: 10, h: 10 }, { x: 900, y: 900 })).toMatchObject({ size: 64 });
  });
});

describe('what a box says inside its element', () => {
  const parts = { title: { kind: 'text' }, icon: { kind: 'icon' }, note: { kind: 'text', label: 'v1' }, health: { kind: 'status' }, rule: { kind: 'line' } };
  it('leaves out its own fields and what has no words', () => {
    expect(filledParts(parts, { note: 'v2' })).toEqual([
      { name: 'note', kind: 'text', usual: 'v1', own: 'v2' },
      { name: 'health', kind: 'status', usual: undefined, own: undefined },
    ]);
  });
  it('is written short, keeps the look of a part and goes away whole', () => {
    const note = { name: 'note', kind: 'text' } as const;
    expect(withFilled(undefined, note, 'v2')).toEqual({ note: 'v2' });
    expect(withFilled({ note: { color: '#112233' } }, note, 'v2')).toEqual({ note: { color: '#112233', label: 'v2' } });
    expect(withFilled({ note: { color: '#112233', label: 'v2' } }, note, undefined)).toEqual({ note: { color: '#112233' } });
    expect(withFilled({ note: 'v2' }, note, undefined)).toBeNull();
  });
});

describe('the architecture set', () => {
  it('is a whole package, not changed by hand, with ports in each element', () => {
    const { copy } = architecturePack();
    expect(isChangedByHand(copy)).toBe(false);
    expect(readPack(writePack(architecturePack()))).toMatchObject({ pack: { name: 'oak/architecture', copy: { templates: copy.templates } } });
    expect(Object.keys(copy.templates ?? {})).toEqual([...ARCHITECTURE_ELEMENTS]);
    expect(ARCHITECTURE_ELEMENTS).toHaveLength(10);
    for (const template of Object.values(copy.templates ?? {})) expect(Object.values(partsIn(template)).filter(({ kind }) => kind === 'port').length).toBeGreaterThan(1);
  });
  it.each(['architecture', 'flow', 'state', 'class'] as const)('is drawn in %s', async (kind) => {
    const template = architecturePack().copy.templates?.service;
    if (!template) throw new Error('no service');
    const doc = elementDoc(template, { colors: {}, styles: {}, motions: {} } as never, { kind, title: 'Billing', sub: 'NestJS' });
    const { svg } = await renderDiagram(parseDiagram(loadSource(JSON.stringify(doc), 'json').data));
    expect(svg).toContain('>Billing<');
    expect(svg).toContain('v2.1');
    expect(svg).toContain('data-port="http"');
  });
});

describe('the commands', () => {
  const flow = (): JsonObject => ({ type: 'flow', nodes: [{ id: 'pay', label: 'Pay', sub: 'NestJS', icon: 'server', fill: '#ff0000' }, { id: 'db', label: 'Base' }], edges: [] });

  it('make an element from a box, which keeps its name', () => {
    const { doc, refused } = runCommand(flow(), { name: 'template_define', args: { action: 'from_box', id: 'pay', name: 'service', element: true } }, CTX);
    expect(refused).toBeUndefined();
    const template = (doc?.templates as Record<string, JsonObject>).service;
    expect(isElement(template)).toBe(true);
    expect(Object.keys(partsIn(template))).toEqual(['icon', 'title', 'sub', 'in', 'out']);
    expect(template).toMatchObject({ fill: '#ff0000', w: expect.any(Number), h: expect.any(Number) });
    expect((doc?.nodes as JsonObject[])[0]).toMatchObject({ id: 'pay', label: 'Pay', as: 'service' });
    expect(doc?.format).toBe(6);
  });
  it('make one from a plain box too', () => {
    const { doc, refused } = runCommand(flow(), { name: 'template_define', args: { action: 'from_box', id: 'db', name: 'store', element: true } }, CTX);
    expect(refused).toBeUndefined();
    expect(partsOfBox({})).toEqual(partsIn((doc?.templates as Record<string, JsonObject>).store));
  });
  it('connect to a port', () => {
    const file = withPackage({ ...flow(), format: 6 }, architecturePack());
    (file.nodes as JsonObject[])[0] = { id: 'pay', label: 'Pay', as: architectureRef('service') };
    const { doc, refused } = runCommand(file, { name: 'connect', args: { from: 'pay.out', to: 'db' } }, CTX);
    expect(refused).toBeUndefined();
    expect(doc?.edges).toEqual([{ from: 'pay.out', to: 'db' }]);
  });
  it('refuse a part that is not right, and say why', () => {
    const { refused } = runCommand(flow(), { name: 'template_define', args: { action: 'set', name: 'bad', template: { parts: { a: { kind: 'nope' } } } } }, CTX);
    expect(refused).toContain('kind');
  });
});
