import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { packageHash } from 'oak-format/engine/model/four/pack.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { agreed, apartBy, change, lateBy, meet, people, sync } from '../test-utils/people.js';
import { DOC_ROOT } from './json-yjs.js';

const NAME = 'acme/brand';
const COLORS = ['#c33c00', '#0055aa', '#00aa55', '#aa0055'];

/** A copy as a package of the community has it, with its fingerprint. */
function copy(version: number, more: JsonObject = {}): JsonObject {
  const whole: JsonObject = {
    version,
    order: 1,
    title: `Acme ${version}`,
    colors: { brand: COLORS[version - 1] ?? '#112233', [`only-${version}`]: '#010203' },
    styles: { '.critical': { order: 1, stroke: 'brand', weight: version } },
    templates: { service: { tech: 'nestjs', class: 'critical' } },
    ...more,
  };
  const read = definitionsIn({ packages: { [NAME]: whole } }).packages?.[NAME];
  if (!read) throw new Error('not a copy');
  return { ...whole, hash: packageHash(read) };
}

const flow = (more: JsonObject = {}): JsonObject => ({ type: 'flow', format: 4, nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }], ...more });
const plain = ({ format: _format, ...rest }: JsonObject): JsonObject => rest;
const withPack = (one: JsonObject, more: JsonObject = {}): JsonObject => flow({ packages: { [NAME]: one }, ...more });
const packOf = (doc: JsonObject): Json | undefined => (isObject(doc.packages) ? doc.packages[NAME] : undefined);
const play = (...actions: JsonObject[]): JsonObject => ({ preset: 'scene', steps: [{ label: 'Uno', actions }] });

/** A file that a strict reading takes, and where no name points to nothing. */
function sound(doc: JsonObject): JsonObject {
  expect(() => checkDiagram(doc)).not.toThrow();
  return doc;
}

const pulse: JsonObject = { durationMs: 500, frames: [{ at: 0 }, { at: 100, scale: 1.2 }] };
const drop: JsonObject = { durationMs: 500, frames: [{ at: 0, y: -60 }, { at: 100, y: 0 }] };
const alert: JsonObject = { actions: [{ do: 'set', on: 'target', look: { stroke: 'red' } }] };
const boxes = (more: JsonObject): JsonObject => ({ nodes: [{ id: 'a', label: 'A', ...more }, { id: 'b', label: 'B' }] });

describe.each([
  ['apart', apartBy(meet)],
  ['on a copy that is behind', lateBy(meet)],
])('format 4 shared by several people, %s', (_name, merge) => {
  it.each([
    [[2, 3]],
    [[3, 2]],
    [[2, 3, 4]],
    [[4, 1, 2]],
  ])('leaves one of the versions %j of a package, whole', (versions) => {
    const merged = sound(merge(withPack(copy(1), boxes({ as: 'service' })), ...versions.map((version) => withPack(copy(version), boxes({ as: 'service' })))));
    expect(versions.map((version) => copy(version))).toContainEqual(packOf(merged));
  });

  it('leaves one whole copy when two people add the same package to a file that had none', () => {
    const merged = sound(merge(flow(), withPack(copy(2)), withPack(copy(3))));
    expect([copy(2), copy(3)]).toContainEqual(packOf(merged));
  });

  it('keeps two packages added at once, and the edit of a box', () => {
    const merged = merge(flow(), withPack(copy(1)), flow({ packages: { 'other/icons': copy(2) } }), flow(boxes({ label: 'Otro' })));
    expect(merged.packages).toEqual({ [NAME]: copy(1), 'other/icons': copy(2) });
    expect(merged.nodes).toMatchObject([{ label: 'Otro' }, { label: 'B' }]);
  });

  it('brings back a package that somebody took out while another one started to use what only it gives', () => {
    const uses: JsonObject[] = [{ as: 'service' }, { as: 'brand.service' }, { class: 'critical' }, { stroke: 'brand.brand' }];
    for (const use of uses) {
      const merged = sound(merge(withPack(copy(1)), flow(), withPack(copy(1), boxes(use))));
      expect(packOf(merged)).toEqual(copy(1));
      expect(merged.nodes).toMatchObject([use, {}]);
    }
  });

  it('leaves a package out when nobody uses it', () => {
    expect(packOf(merge(withPack(copy(1)), flow(), withPack(copy(1), { title: 'Otro' })))).toBeUndefined();
  });

  it.each<[string, JsonObject, JsonObject]>([
    ['a constant', { values: { version: '2.1' } }, boxes({ label: 'A {{version}}' })],
    ['a template', { templates: { service: { tech: 'nestjs' } } }, boxes({ as: 'service' })],
    ['a transition', { transitions: { drop } }, { animate: play({ do: 'show', on: ['a'], with: 'drop' }) }],
    ['an effect', { effects: { alert } }, { animate: play({ do: 'run', effect: 'alert', on: 'a' }) }],
  ])('%s that one takes out while another starts to use it is there again', (_what, defined, use) => {
    const merged = sound(merge(flow(defined), flow(), flow({ ...defined, ...use })));
    expect(merged).toMatchObject({ ...defined, ...use });
  });

  it('brings back the style that is the base of a new one', () => {
    const base = { '.base': { order: 1, weight: 2 } };
    const merged = sound(merge(flow({ styles: base }), flow(), flow({ styles: { ...base, '.strong': { order: 2, class: 'base' } } })));
    expect(merged.styles).toMatchObject({ '.base': { weight: 2 }, '.strong': { class: 'base' } });
  });

  it('brings back what a definition that comes back names, too', () => {
    const defined: JsonObject = { motions: { pulse }, effects: { alert: { actions: [{ do: 'play', motion: 'pulse', on: 'target' }] } } };
    const merged = sound(merge(flow(defined), flow(), flow({ ...defined, animate: play({ do: 'run', effect: 'alert', on: 'a' }) })));
    expect(merged).toMatchObject(defined);
  });

  it('keeps the new use when another person gives the definition another name', () => {
    const merged = sound(merge(flow({ templates: { service: { tech: 'nestjs' } } }), flow({ templates: { box: { tech: 'nestjs' } } }), flow({ templates: { service: { tech: 'nestjs' } }, ...boxes({ as: 'service' }) })));
    expect(merged.templates).toEqual({ service: { tech: 'nestjs' }, box: { tech: 'nestjs' } });
  });

  it('keeps what one adds while another takes out the last one of the same kind', () => {
    for (const kind of ['values', 'templates', 'effects', 'transitions']) {
      const [one, two] = ({ values: ['1', '2'], templates: [{ tech: 'nestjs' }, { tech: 'react' }], effects: [alert, alert], transitions: [drop, drop] } as Record<string, [Json, Json]>)[kind] ?? ['', ''];
      const merged = merge(flow({ [kind]: { first: one } }), flow(), flow({ [kind]: { first: one, second: two } }));
      expect(merged[kind], kind).toEqual({ second: two });
    }
  });

  it('merges the fields that two people change in one template', () => {
    const template = (more: JsonObject): JsonObject => flow({ templates: { service: { tech: 'nestjs', ...more } }, ...boxes({ as: 'service' }) });
    expect(sound(merge(template({}), template({ kind: 'database', w: 200 }), template({ sub: 'Node' }))).templates).toEqual({ service: { tech: 'nestjs', kind: 'database', w: 200, sub: 'Node' } });
  });

  it('takes out the run of a piece that another person deleted, and leaves what waited for it', () => {
    const start = flow({ effects: { alert }, animate: play({ do: 'show', on: ['b'] }) });
    const running = flow({ effects: { alert }, animate: play({ do: 'show', on: ['b'] }, { do: 'run', effect: 'alert', on: 'a', then: [{ do: 'hide', on: ['b'] }] }) });
    const without = flow({ effects: { alert }, nodes: [{ id: 'b', label: 'B' }], edges: [], animate: play({ do: 'show', on: ['b'] }) });
    const merged = sound(merge(start, without, running));
    expect(merged.animate).toMatchObject({ steps: [{ actions: [{ do: 'show', on: ['b'] }, { do: 'hide', on: ['b'] }] }] });
  });

  it('ends with format 4 when one person raises the file and another works on it as it was', () => {
    const old = { ...plain(flow()), format: 3 };
    const merged = sound(merge(old, flow({ values: { version: '1' }, ...boxes({ label: 'A {{version}}' }) }), { ...old, title: 'Tienda' }));
    expect(merged).toMatchObject({ format: 4, title: 'Tienda', values: { version: '1' } });
  });

  it('shares definitions between pages, and one comes back in the level where it was', () => {
    const pages = (shared: JsonObject, one: JsonObject): JsonObject => ({
      type: 'pages',
      format: 4,
      ...shared,
      pages: [{ id: 'p', name: 'P', diagram: plain(flow(one)) }, { id: 'q', name: 'Q', diagram: plain(flow()) }],
    });
    const shared = { templates: { service: { tech: 'nestjs' } }, packages: { [NAME]: copy(1) } };
    const merged = sound(merge(pages(shared, {}), pages({}, {}), pages(shared, boxes({ as: 'service', class: 'critical' }))));
    expect(merged).toMatchObject(shared);
    expect(JSON.stringify(merged.pages)).not.toContain('templates');
  });
});

describe('the names of the definitions', () => {
  it.each(['type', 'comments', 'constructor', 'positions'])('may be %s, and nothing is added next to them', (name) => {
    const start = flow({ values: { [name]: '1' }, packages: { [NAME]: copy(1, { values: { [name]: 'x' } }) } });
    const [doc] = people(1, start);
    if (!doc) throw new Error('nobody');
    sync.ensureContainers(doc);
    const root = doc.getMap(DOC_ROOT);
    const values = root.get('values');
    if (!(values instanceof Y.Map)) throw new Error('no values');
    sync.ensureContainersIn(doc, [values, root.get('packages')]);
    expect([...values.keys()]).toEqual([name]);
    expect(sync.readDoc(doc)).toEqual(start);
  });

  it('do not reach the prototype of an object', () => {
    const start: JsonObject = JSON.parse('{"type":"flow","format":4,"nodes":[],"edges":[],"values":{"__proto__":"1"}}') as JsonObject;
    const [doc] = people(1, start);
    if (!doc) throw new Error('nobody');
    expect(Object.keys(sync.readDoc(doc).values ?? {})).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

it('a package with empty parts keeps its fingerprint', () => {
  const start = withPack(copy(1, { icons: {} }));
  const [doc] = people(1, start);
  if (!doc) throw new Error('nobody');
  expect(packOf(sync.readDoc(doc))).toEqual(copy(1, { icons: {} }));
});

it('a definition that its author is still writing is not changed for the one of before', () => {
  const start = flow({ templates: { service: { tech: 'nestjs' } }, ...boxes({ as: 'service' }) });
  const wrong = flow({ templates: { service: 'nes' }, ...boxes({ as: 'service' }) });
  const docs = people(2, start);
  const [mine, theirs] = docs;
  if (!mine || !theirs) throw new Error('nobody');
  change(mine, start, wrong);
  change(theirs, start, { ...start, title: 'Otro' });
  meet(docs);
  expect(agreed(docs)).toEqual({ ...wrong, title: 'Otro' });
});
