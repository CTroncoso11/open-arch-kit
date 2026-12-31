import { describe, expect, it } from 'vitest';
import { valueAt } from 'oak-format/engine/model/four/places.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { hasDefinition, levelsOf, moveStyle, renameDefinition, setDefinition, setStyle, usesOf, withoutEntry, type DefinitionUse } from './edit.js';
import { usesOfPackage } from './packages.js';
import { holderOf, namesOf, namesSaid, type NamedKind } from './uses.js';

/** The uses as they were counted before they were remembered: one walk of the file for each name. */
function walked(file: JsonObject, at: string, kind: NamedKind, name: string): DefinitionUse[] {
  return levelsOf(file)
    .filter((level) => level.at === at || (at === '' && !hasDefinition(level.owner, kind, name)))
    .flatMap(({ owner, page }) => {
      const fields = new Map(namesSaid(owner).filter((ref) => namesOf(ref).some((said) => said.kind === kind && said.name === name)).map((ref) => [JSON.stringify(holderOf(ref.path)), ref.path]));
      return [...fields.values()].flatMap((field) => {
        const { holder: path, key } = holderOf(field);
        const holder = valueAt(owner, path);
        return isObject(holder) ? [{ holder, key, page, path }] : [];
      });
    });
}

const page = (id: string, more: JsonObject = {}): JsonObject => ({
  id,
  name: id,
  diagram: {
    type: 'flow',
    nodes: [
      { id: 'a', label: 'A {{version}} {{version}} {{other}}', class: ['x', 'y', 'x'], fill: 'brand', icon: 'own:logo', as: 'service' },
      { id: 'b', class: 'x', stroke: 'brand', textColor: 'other' },
    ],
    edges: [{ from: 'a', to: 'b', class: 'y', color: 'brand', carry: 'box', label: '{{version}}' }],
    animate: [{ actions: [{ do: 'pulse', on: 'a', motion: 'blink' }, { do: 'send', from: 'a', to: 'b', packet: 'box' }, { do: 'run', effect: 'all' }] }],
    scenarios: [{ id: 's', title: 'S', steps: [{ actions: [{ do: 'pulse', on: 'b', motion: 'blink' }] }] }],
    ...more,
  },
});
const FILE: JsonObject = {
  type: 'pages',
  format: 4,
  colors: { brand: '#112233', other: '#445566' },
  styles: { '.x': { order: 1, fill: 'brand' }, '.y': { order: 2, stroke: 'brand', color: 'other' }, node: { order: 3, fill: 'other' } },
  motions: { blink: { durationMs: 300, frames: [{ at: 0, fill: 'brand' }, { at: 1 }] } },
  packets: { box: { color: 'brand', label: '{{version}}' } },
  icons: { logo: '<svg/>' },
  values: { version: '2', other: '3' },
  templates: { service: { class: 'x', icon: 'own:logo', label: '{{version}}' } },
  effects: { all: { actions: [{ do: 'pulse', on: 'a', motion: 'blink' }] } },
  packages: { 'acme/look': { version: 1, colors: { given: '#abcdef' }, styles: { '.x': { order: 1, fill: 'given' }, '.pack': { order: 2 } } } },
  pages: [page('one'), page('two', { colors: { brand: '#ffffff' }, styles: { '.x': { order: 1, fill: 'brand' } } }), page('three', { nodes: [{ id: 'c', class: ['pack', 'look.pack'], fill: 'look.given' }] })],
};
const NAMES: readonly [NamedKind, readonly string[]][] = [
  ['colors', ['brand', 'other', 'look.given', 'none']],
  ['styles', ['.x', '.y', '.pack', 'node']],
  ['motions', ['blink']],
  ['packets', ['box']],
  ['icons', ['logo']],
  ['values', ['version', 'other']],
  ['templates', ['service']],
  ['effects', ['all']],
];
const everyUse = (file: JsonObject, uses: typeof usesOf): unknown[] =>
  levelsOf(file).flatMap(({ at }) => NAMES.flatMap(([kind, names]) => names.map((name) => [at, kind, name, uses(file, at, kind, name)])));

describe('the uses that are remembered', () => {
  it('are those of a walk of the file for each name, in the same order', () => {
    const asked = everyUse(FILE, usesOf);
    expect(asked).toEqual(everyUse(FILE, walked));
    expect(usesOf(FILE, '', 'styles', '.x').length).toBe(3);
    expect(everyUse(FILE, usesOf)).toEqual(asked);
  });

  it('are the new ones after each edit', () => {
    everyUse(FILE, usesOf);
    const edits: JsonObject[] = [
      setStyle(FILE, '', '.new', { fill: 'other' }),
      setStyle(FILE, 'pages.0.diagram', '.x', { fill: 'other' }),
      setStyle(FILE, '', '.x', { fill: null }),
      setDefinition(FILE, 'pages.1.diagram', 'motions', 'blink', { durationMs: 300, frames: [{ at: 0, fill: 'other' }] }),
      renameDefinition(FILE, '', 'colors', 'brand', 'none'),
      withoutEntry(FILE, '', 'styles', '.y'),
      moveStyle(FILE, '', '.x', 1),
    ];
    for (const file of edits) expect(everyUse(file, usesOf)).toEqual(everyUse(file, walked));
    expect(usesOf(renameDefinition(FILE, '', 'colors', 'brand', 'none'), '', 'colors', 'none').length).toBeGreaterThan(0);
  });

  it('cannot be changed by who asks for them', () => {
    const before = structuredClone(usesOf(FILE, '', 'styles', '.x'));
    const asked = usesOf(FILE, '', 'styles', '.x');
    for (const { path } of asked) path.length = 0;
    asked.length = 0;
    expect(usesOf(FILE, '', 'styles', '.x')).toEqual(before);
  });

  it('of a package are those that nothing else gives', () => {
    expect(usesOfPackage(FILE, 'acme/look').map(({ page: at, key, path }) => [at, ...path, key].join('.'))).toEqual(['three.nodes.0.class', 'three.nodes.0.class', 'three.nodes.0.fill']);
  });
});

describe('an edit of a definition', () => {
  it('leaves the file as it was, and the pages that it does not touch are the same objects', () => {
    const before = structuredClone(FILE);
    const root = setStyle(FILE, '', '.x', { fill: 'other' });
    expect(FILE).toEqual(before);
    expect(root.pages).toBe(FILE.pages);
    expect(getAt(root, 'styles')).toMatchObject({ '.x': { order: 1, fill: 'other' } });
    const inPage = setStyle(FILE, 'pages.1.diagram', '.x', { fill: 'other' });
    expect(FILE).toEqual(before);
    expect(getAt(inPage, 'pages.0')).toBe(getAt(FILE, 'pages.0'));
    expect(getAt(inPage, 'pages.1.diagram.styles')).toEqual({ '.x': { order: 1, fill: 'other' } });
    expect(Object.keys(inPage)).toEqual(Object.keys(FILE));
  });
});
