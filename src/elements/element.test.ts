import { describe, expect, it } from 'vitest';
import type { Template } from 'oak-format/engine/model/four/types.js';
import { packageFrom } from 'oak-format/engine/model/four/pack.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { loadSource } from '../source.js';
import { elementDoc } from './element.js';

const packed: JsonObject = {
  type: 'flow',
  format: 6,
  colors: { sea: '#114477' },
  styles: { node: { order: 1, radius: 5 }, '.deep': { order: 2, fill: 'sea' } },
  templates: { tank: { class: 'deep', parts: { title: { kind: 'text', at: 'center' } } } },
  nodes: [],
  edges: [],
};
const { copy } = packageFrom(packed, { colors: ['sea'], styles: ['.deep'], templates: ['tank'] }, { name: 'acme/brand', version: 1, title: 'Brand', author: 'Acme', license: 'CC-BY-4.0' });

const other = packageFrom({ ...packed, colors: { spare: '#010101' }, styles: { '.spare': { order: 1, fill: 'spare' } }, templates: {} }, { colors: ['spare'], styles: ['.spare'] }, { name: 'acme/spare', version: 1, title: 'Other', author: 'Acme', license: 'CC-BY-4.0' }).copy;

const BASE: Template = { class: 'soft', parts: { title: { kind: 'text', at: 'top-left', color: 'ink' }, note: { kind: 'text', at: 'bottom', label: 'Version {{version}}' } } } as never;
const SERVICE: Template = { as: 'base', stroke: 'edge', parts: { sub: { kind: 'text', at: 'left' }, tag: { kind: 'text', at: 'top-right', sample: 'v2' } } } as never;
const ALL: Definitions = {
  colors: { ink: '#223344', edge: '#aa5500', plain: '#0055aa', page: '#fafafa', spare: '#010203' },
  styles: { page: { order: 1, fill: 'page' }, node: { order: 2, stroke: 'plain', radius: 4 }, '.root': { order: 3, radius: 9 }, '.soft': { order: 4, class: ['root'], fill: 'plain' }, '.spare': { order: 5, fill: 'spare' } },
  motions: { spare: { durationMs: 500, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.2 }] } },
  values: { version: '3.1', spare: 'nothing' },
  templates: { base: BASE, service: SERVICE, other: { fill: 'spare' } as never },
  packages: { 'acme/brand': copy, 'acme/spare': other },
} as never;

const LOOK = { kind: 'flow', title: 'Billing', sub: 'NestJS' } as const;
/** What `elementDoc` gave before: the same box with all the definitions of the file. */
const withAll = (doc: JsonObject): JsonObject => ({ ...JSON.parse(JSON.stringify(ALL)), ...doc, colors: ALL.colors, styles: ALL.styles, values: ALL.values, motions: ALL.motions, packages: ALL.packages, templates: { ...ALL.templates, ...(doc.templates as JsonObject) } }) as JsonObject;
const svgOf = async (doc: JsonObject): Promise<string> => (await renderDiagram(parseDiagram(loadSource(JSON.stringify(doc), 'json').data))).svg;

describe('the drawing of one element', () => {
  it.each([
    ['of the file', SERVICE, undefined],
    ['of a package', copy.templates?.tank as Template, 'brand.tank'],
  ])('%s has only what it uses, and is the same to the byte', async (_name, template, ref) => {
    const doc = elementDoc(template, ALL, { ...LOOK, ref });
    expect(JSON.stringify(doc)).not.toContain('spare');
    expect(await svgOf(doc)).toBe(await svgOf(withAll(doc)));
  });

  it('keeps what its base, its values and the styles without a name use', () => {
    const doc = elementDoc(SERVICE, ALL, LOOK);
    expect(Object.keys(doc.colors as object).sort()).toEqual(['edge', 'ink', 'page', 'plain']);
    expect(Object.keys(doc.styles as object).sort()).toEqual(['.root', '.soft', 'node', 'page']);
    expect(doc.values).toEqual({ version: '3.1' });
    expect(Object.keys(doc.templates as object).sort()).toEqual(['base', 'oak-element']);
  });

  it('keeps a package that dresses every box', () => {
    const dressed = { ...copy, styles: { node: { order: 1, radius: 5 } } } as never;
    expect(Object.keys(elementDoc(SERVICE, { ...ALL, packages: { 'acme/spare': other, 'acme/dressed': dressed } }, LOOK).packages as object)).toEqual(['acme/dressed']);
  });

  it('does not change when another element does', () => {
    const later = { ...ALL, templates: { ...ALL.templates, other: { fill: 'ink' } } } as Definitions;
    expect(elementDoc(SERVICE, later, LOOK)).toEqual(elementDoc(SERVICE, ALL, LOOK));
  });
});
