import { describe, expect, it } from 'vitest';
import { packageHash, readPack, writePack } from 'oak-format/engine/model/four/pack.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { LOOK_LIMIT } from 'oak-format/engine/model/look/rules.js';
import { CTX, changed, runOn as run, sound } from '../test-utils/commands.js';
import { runCommand } from './run.js';
import { speakIn } from '../i18n/request-lang.js';
import type { JsonObject } from '../model/index.js';

const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedido {{version}}',
  nodes: [{ id: 'a', label: 'Recibir {{version}}', class: 'critico', as: 'service' }, { id: 'b', label: 'Guardar' }],
  edges: [{ from: 'a', to: 'b', label: 'pasa {{version}}' }],
  zones: [],
  templates: { service: { tech: 'nestjs', label: 'Base {{version}}' } },
  styles: { '.critico': { order: 1, fill: '#ffffff' }, '.soft': { order: 2, opacity: 0.5 } },
  values: { version: '2.1' },
  format: 4,
};

describe('value_define', () => {
  it('defines, renames in every text and removes a value, writing format 4', () => {
    const made = run({ type: 'flow', nodes: [{ id: 'a', label: 'API' }], edges: [] }, 'value_define', { action: 'set', name: 'version', value: '2.1' });
    expect(made.doc).toMatchObject({ format: 4, values: { version: '2.1' } });

    const renamed = run(FLOW, 'value_define', { action: 'rename', name: 'version', to: 'release' });
    expect(renamed.doc).toMatchObject({ values: { release: '2.1' }, title: 'Pedido {{release}}' });
    expect((renamed.doc?.nodes as JsonObject[])[0]?.label).toBe('Recibir {{release}}');
    expect((renamed.doc?.edges as JsonObject[])[0]?.label).toBe('pasa {{release}}');
    expect((renamed.doc?.templates as JsonObject).service).toMatchObject({ label: 'Base {{release}}' });

    const refused = run(FLOW, 'value_define', { action: 'remove', name: 'version' });
    expect(refused.refused).toMatch(/value_define: version .*en uso: .*\ba\b/);
    const forced = run(FLOW, 'value_define', { action: 'remove', name: 'version', force: true });
    expect(forced.doc).not.toHaveProperty('values');
    expect(forced.doc?.format).toBe(4);
    expect(forced.doc?.title).toBe('Pedido ');
    expect((forced.doc?.nodes as JsonObject[])[0]?.label).toBe('Recibir ');
  });

  it('defines a value on one page of a pages file', () => {
    const pages: JsonObject = {
      type: 'pages',
      format: 4,
      pages: [
        { id: 'p', name: 'P', diagram: { type: 'flow', title: '{{version}}', nodes: [], edges: [] } },
        { id: 'q', name: 'Q', diagram: { type: 'flow', nodes: [], edges: [] } },
      ],
    };
    const made = run(pages, 'value_define', { action: 'set', name: 'version', value: '1', level: 'page' }, 'p');
    expect(made.doc?.format).toBe(4);
    expect((((made.doc?.pages as JsonObject[])[0]?.diagram as JsonObject).values as JsonObject).version).toBe('1');
    expect((((made.doc?.pages as JsonObject[])[1]?.diagram as JsonObject).values)).toBeUndefined();
  });

  it('refuses bad names, a value inside another and a rename to a name already used', () => {
    expect(run(FLOW, 'value_define', { action: 'set', name: '1bad', value: 'x' }).refused).toMatch(/^value_define: /);
    expect(run(FLOW, 'value_define', { action: 'set', name: 'version', value: '{{version}}' }).refused).toMatch(/no puede contener/);
    expect(run({ ...FLOW, values: { version: '1', release: '2' } }, 'value_define', { action: 'rename', name: 'version', to: 'release' }).refused).toMatch(/ya existe/);
  });

  it('handles a hostile name as a field of its own', () => {
    const made = run({ type: 'flow', nodes: [{ id: 'a', label: '{{constructor}}' }], edges: [] }, 'value_define', { action: 'set', name: 'constructor', value: 'x' });
    expect(made.doc).toBeDefined();
    expect(Object.hasOwn((made.doc?.values as JsonObject), 'constructor')).toBe(true);
    const renamed = run(made.doc ?? FLOW, 'value_define', { action: 'rename', name: 'constructor', to: 'version' });
    expect(Object.hasOwn((renamed.doc?.values as JsonObject), 'constructor')).toBe(false);
    expect((renamed.doc?.nodes as JsonObject[])[0]?.label).toBe('{{version}}');
  });
});

describe('template_define', () => {
  it('creates a template from a box and moves its fields there', () => {
    const doc: JsonObject = {
      type: 'flow',
      format: 4,
      nodes: [{ id: 'api', label: 'API', tech: 'nestjs', class: 'critico', x: 10, y: 20 }],
      edges: [],
      styles: { '.critico': { order: 1 } },
    };
    const made = run(doc, 'template_define', { action: 'from_box', id: 'api', name: 'service' });
    expect((made.doc?.templates as JsonObject).service).toEqual({ tech: 'nestjs', class: 'critico' });
    expect((made.doc?.nodes as JsonObject[])[0]).toEqual({ id: 'api', label: 'API', as: 'service', x: 10, y: 20 });
    expect(made.touched).toEqual(['api']);
  });

  it('renames the uses in as and refuses removing a template in use until force', () => {
    const renamed = run(FLOW, 'template_define', { action: 'rename', name: 'service', to: 'box' });
    expect((renamed.doc?.nodes as JsonObject[])[0]?.as).toBe('box');
    expect((renamed.doc?.templates as JsonObject)).toHaveProperty('box');
    const refused = run(FLOW, 'template_define', { action: 'remove', name: 'service' });
    expect(refused.refused).toMatch(/service .*en uso: a/);
    const forced = run(FLOW, 'template_define', { action: 'remove', name: 'service', force: true });
    expect(forced.doc).not.toHaveProperty('templates');
    expect((forced.doc?.nodes as JsonObject[])[0]).not.toHaveProperty('as');
    expect((forced.doc?.nodes as JsonObject[])[0]?.label).toBe('Recibir {{version}}');
  });

  it('keeps id and place out of a template', () => {
    expect(run(FLOW, 'template_define', { action: 'set', name: 'x', template: { id: 'a', label: 'X' } }).refused).toMatch(/id/);
    expect(run(FLOW, 'template_define', { action: 'set', name: 'x', template: { locked: true } }).refused).toMatch(/locked/);
  });
});

describe('transition_define', () => {
  const base: JsonObject = {
    type: 'flow',
    format: 4,
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [],
    transitions: { drop: { durationMs: 500, frames: [{ at: 0 }] } },
    animate: { steps: [{ actions: [{ do: 'show', on: ['a'], with: 'drop' }] }] },
  };

  it('defines a transition, checks its points and renames it in with', () => {
    const made = run({ type: 'flow', nodes: [], edges: [] }, 'transition_define', { action: 'set', name: 'drop', durationMs: 500, frames: [{ at: 0, y: -60, opacity: 0 }, { at: 100 }] });
    expect(made.doc).toMatchObject({ format: 4, transitions: { drop: { durationMs: 500 } } });
    expect(run(base, 'transition_define', { action: 'set', name: 'bad', durationMs: 0, frames: [{ at: 0 }] }).refused).toMatch(/duración/);
    expect(run(base, 'transition_define', { action: 'set', name: 'bad', durationMs: 500, frames: [{ at: 50 }, { at: 20 }] }).refused).toMatch(/at/);
    const renamed = run(base, 'transition_define', { action: 'rename', name: 'drop', to: 'fall' });
    expect((((renamed.doc?.animate as JsonObject).steps as JsonObject[])[0]?.actions as JsonObject[])[0]?.with).toBe('fall');
    expect(renamed.doc?.transitions).toHaveProperty('fall');
  });

  it('refuses to remove a transition in use and force removes only with', () => {
    const refused = run(base, 'transition_define', { action: 'remove', name: 'drop' });
    expect(refused.refused).toMatch(/drop .*en uso: paso 0/);
    const forced = run(base, 'transition_define', { action: 'remove', name: 'drop', force: true });
    expect((((forced.doc?.animate as JsonObject).steps as JsonObject[])[0]?.actions as JsonObject[])[0]).toEqual({ do: 'show', on: ['a'] });
    expect(forced.doc).not.toHaveProperty('transitions');
  });
});

describe('effect_define', () => {
  const beat: JsonObject = { durationMs: 300, frames: [{ at: 0 }, { at: 50, scale: 1.1 }] };
  const base: JsonObject = {
    type: 'flow',
    format: 4,
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [],
    motions: { beat },
    effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }] } },
    animate: { steps: [{ actions: [{ do: 'run', effect: 'alert', on: 'a', then: [{ do: 'hide', on: ['b'] }] }] }] },
  };

  it('defines an effect of actions on target and refuses run or another piece', () => {
    const made = run(
      { type: 'flow', nodes: [], edges: [], motions: { beat } },
      'effect_define',
      { action: 'set', name: 'alert', actions: [{ do: 'play', motion: 'beat', on: 'target', times: 2 }, { do: 'set', on: 'target', look: { stroke: 'red' } }] },
    );
    expect(made.doc).toMatchObject({ format: 4, effects: { alert: { actions: [{ do: 'play', on: 'target' }, { do: 'set', on: 'target' }] } } });
    expect(run(base, 'effect_define', { action: 'set', name: 'bad', actions: [{ do: 'run', effect: 'alert', on: 'target' }] }).refused).toMatch(/no puede ejecutar otro/);
    expect(run(base, 'effect_define', { action: 'set', name: 'bad', actions: [{ do: 'play', motion: 'beat', on: 'a' }] }).refused).toMatch(/target/);
    expect(run(base, 'effect_define', { action: 'set', name: 'bad', actions: [{ do: 'show', on: ['a'] }] }).refused).toMatch(/target/);
  });

  it('renames the run effect and forces removal keeping the then', () => {
    const renamed = run(base, 'effect_define', { action: 'rename', name: 'alert', to: 'ping' });
    expect((((renamed.doc?.animate as JsonObject).steps as JsonObject[])[0]?.actions as JsonObject[])[0]?.effect).toBe('ping');
    expect(renamed.doc?.effects).toHaveProperty('ping');
    const refused = run(base, 'effect_define', { action: 'remove', name: 'alert' });
    expect(refused.refused).toMatch(/alert .*en uso: paso 0/);
    const forced = run(base, 'effect_define', { action: 'remove', name: 'alert', force: true });
    expect((((forced.doc?.animate as JsonObject).steps as JsonObject[])[0]?.actions as JsonObject[])).toEqual([{ do: 'hide', on: ['b'] }]);
  });
});

describe('style_rule base styles', () => {
  it('sets and clears the base of a style, keeping format 4', () => {
    const made = run(FLOW, 'style_rule', { action: 'set_base', name: '.soft', base: '.critico' });
    expect((made.doc?.styles as JsonObject)['.soft']).toEqual({ order: 2, class: 'critico', opacity: 0.5 });
    expect(made.doc?.format).toBe(4);
    const cleared = run(made.doc ?? FLOW, 'style_rule', { action: 'set_base', name: '.soft', base: null });
    expect((cleared.doc?.styles as JsonObject)['.soft']).toEqual({ order: 2, opacity: 0.5 });
    expect(cleared.doc?.format).toBe(4);
    const viaLook = run(FLOW, 'style_rule', { action: 'set_style', name: '.soft', look: { class: 'critico' } });
    expect((viaLook.doc?.styles as JsonObject)['.soft']).toEqual({ order: 2, class: 'critico', opacity: 0.5 });
  });

  it('refuses a missing base, a circle and more than four levels', () => {
    expect(run(FLOW, 'style_rule', { action: 'set_base', name: '.soft', base: 'missing' }).refused).toMatch(/no existe el estilo "\.missing"/);
    expect(run(FLOW, 'style_rule', { action: 'set_base', name: '.critico', base: 'critico' }).refused).toMatch(/ciclo/);
    const chain: JsonObject = {
      ...FLOW,
      styles: {
        '.a': { order: 1 },
        '.b': { order: 2, class: 'a' },
        '.c': { order: 3, class: 'b' },
        '.d': { order: 4, class: 'c' },
        '.soft': { order: 5 },
      },
    };
    expect(run(chain, 'style_rule', { action: 'set_base', name: '.soft', base: 'd' }).refused).toMatch(/niveles/);
  });

  it('renames the base style in the styles that use it', () => {
    const based: JsonObject = { ...FLOW, styles: { '.critico': { order: 1, fill: '#ffffff' }, '.soft': { order: 2, class: 'critico', opacity: 0.5 } } };
    const renamed = run(based, 'style_rule', { action: 'rename_style', name: '.critico', to: '.urgente' });
    expect((renamed.doc?.styles as JsonObject)['.soft']).toMatchObject({ class: 'urgente' });
    expect((renamed.doc?.nodes as JsonObject[])[0]?.class).toBe('urgente');
  });

  it('accepts a list of base styles in set_style', () => {
    const made = run(FLOW, 'style_rule', { action: 'set_style', name: '.soft', look: { class: ['critico'] } });
    expect((made.doc?.styles as JsonObject)['.soft']).toMatchObject({ class: 'critico' });
  });
});

describe('editing a box with a template and format 4', () => {
  it('writes on the box, not on the template, and keeps format 4 when the last value goes', () => {
    const edited = run(FLOW, 'set_text', { id: 'a', text: 'Nuevo' });
    expect((edited.doc?.nodes as JsonObject[])[0]?.label).toBe('Nuevo');
    expect((edited.doc?.templates as JsonObject).service).toMatchObject({ label: 'Base {{version}}' });
    expect(edited.doc?.format).toBe(4);
    const { values: _values, ...withoutValues } = FLOW;
    const added = run(withoutValues, 'value_define', { action: 'set', name: 'v', value: 'x' });
    const removed = run(added.doc ?? {}, 'value_define', { action: 'remove', name: 'v' });
    expect(removed.doc?.format).toBe(4);
  });
});

/** A copy as the file of a package has it. */
function copyOf(version: number, more: JsonObject = {}): JsonObject {
  const content: JsonObject = {
    version,
    order: 1,
    title: 'Acme',
    colors: { brand: '#c33c00' },
    styles: { '.critical': { order: 1, stroke: 'brand' } },
    templates: { service: { tech: 'nestjs', class: 'critical' } },
    values: { version: '3.0' },
    icons: { logo: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>' },
    effects: { alert: { actions: [{ do: 'set', on: 'target', look: { stroke: 'brand' } }] } },
    ...more,
  };
  const copy = definitionsIn({ packages: { 'acme/brand': content } }).packages?.['acme/brand'];
  if (!copy) throw new Error('no es una copia');
  return { ...content, hash: packageHash(copy) };
}
function textOf(version: number, more?: JsonObject): string {
  const copy = definitionsIn({ packages: { 'acme/brand': copyOf(version, more) } }).packages?.['acme/brand'];
  if (!copy) throw new Error('no es una copia');
  return writePack({ name: 'acme/brand', copy });
}
const EMPTY: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
const packs = (doc: JsonObject | undefined): JsonObject => (doc?.packages ?? {}) as JsonObject;

describe('package_edit', () => {
  it('adds a package from its text or from a copy, and raises the format', () => {
    const fromText = sound(run(EMPTY, 'package_edit', { action: 'add', pack: textOf(1) }));
    expect(fromText).toMatchObject({ format: 4, packages: { 'acme/brand': { version: 1, title: 'Acme' } } });
    const fromCopy = sound(run(EMPTY, 'package_edit', { action: 'add', name: 'acme/brand', copy: copyOf(1) }));
    expect(packs(fromCopy)['acme/brand']).toEqual(copyOf(1));
    expect(run(fromText, 'package_edit', { action: 'add', pack: textOf(2) }).refused).toMatch(/ya existe/);
  });

  it('says that it is still loading while the panel does not have what reads the packages', () => {
    const { packs: _tools, ...ctx } = CTX;
    const loading = runCommand(EMPTY, { name: 'package_edit', args: { action: 'add', pack: textOf(1) } }, ctx);
    expect(loading.refused).toMatch(/todavía se está cargando/);
    const file = sound(run(EMPTY, 'package_edit', { action: 'add', pack: textOf(1) }));
    expect(changed(runCommand(file, { name: 'package_edit', args: { action: 'remove', name: 'acme/brand' } }, ctx)).packages).toBeUndefined();
  });

  it('changes the whole copy for another version, in its place, and says when it is changed by hand', () => {
    const two = sound(run(sound(run(EMPTY, 'package_edit', { action: 'add', pack: textOf(1) })), 'package_edit', { action: 'add', name: 'other/icons', copy: { version: 1 } }));
    const updated = run(two, 'package_edit', { action: 'update', pack: textOf(2, { colors: { brand: '#0055aa', extra: '#112233' } }) });
    expect(packs(sound(updated))['acme/brand']).toMatchObject({ version: 2, order: 1, colors: { brand: '#0055aa', extra: '#112233' } });
    expect(packs(updated.doc)['other/icons']).toEqual(packs(two)['other/icons']);
    expect(updated.summary).not.toMatch(/a mano/);
    const byHand = { ...copyOf(2), colors: { brand: '#000000' } };
    expect(run(two, 'package_edit', { action: 'update', name: 'acme/brand', copy: byHand }).summary).toMatch(/cambiado a mano/);
    expect(run(EMPTY, 'package_edit', { action: 'update', pack: textOf(2) }).refused).toMatch(/no existe el paquete/);
  });

  it('says what the file is left without when a new version does not have it', () => {
    const using = sound(run({ ...EMPTY, nodes: [{ id: 'a', label: 'A', as: 'service' }, { id: 'b' }] , format: 4, packages: { 'acme/brand': copyOf(1) } }, 'set_text', { id: 'b', text: 'B' }));
    const updated = run(using, 'package_edit', { action: 'update', name: 'acme/brand', copy: copyOf(2, { templates: { other: { tech: 'react' } } }) });
    expect(updated.doc).toBeDefined();
    expect(updated.detail).toMatch(/service/);
  });

  it.each<[string, JsonObject]>([
    ['nothing given', {}],
    ['a copy without its name', { copy: { version: 1 } }],
    ['a text that is not a package', { pack: 'color x "#112233"' }],
    ['a name without an owner', { name: 'brand', copy: { version: 1 } }],
    ['a version that is not a number', { name: 'acme/brand', copy: { version: 'uno' } }],
    ['a field that no package has', { name: 'acme/brand', copy: { version: 1, script: 'x' } }],
    ['an icon with code', { name: 'acme/brand', copy: { version: 1, icons: { logo: '<svg viewBox="0 0 9 9"><script>alert(1)</script></svg>' } } }],
  ])('refuses %s', (_what, args) => {
    const refused = run(EMPTY, 'package_edit', { action: 'add', ...args });
    expect(refused.refused).toMatch(/^package_edit: /);
    expect(refused.doc).toBeUndefined();
  });

  const USING: JsonObject = {
    type: 'flow',
    format: 4,
    title: 'Versión {{version}}',
    packages: { 'acme/brand': copyOf(1) },
    nodes: [
      { id: 'a', label: 'A', as: 'brand.service', class: ['critical', 'own'] },
      { id: 'b', label: 'B', stroke: 'brand', icon: 'own:brand.logo' },
    ],
    edges: [{ from: 'a', to: 'b' }],
    styles: { '.own': { order: 1, weight: 2 } },
    animate: { preset: 'scene', steps: [{ label: 'Uno', actions: [{ do: 'run', effect: 'alert', on: 'a', then: [{ do: 'show', on: ['b'] }] }] }] },
  };

  it('refuses to take out a package in use and says where', () => {
    const { refused } = run(USING, 'package_edit', { action: 'remove', name: 'acme/brand' });
    expect(refused).toMatch(/acme\/brand está en uso en \d+ lugares: .*a.*b/);
    expect(speakIn('en', () => run(USING, 'package_edit', { action: 'remove', name: 'acme/brand' }).refused)).toMatch(/is in use in \d+ places/);
  });

  it('takes out with force what only the package gave, and keeps the rest and the format', () => {
    const left = sound(run(USING, 'package_edit', { action: 'remove', name: 'acme/brand', force: true }));
    expect(left).not.toHaveProperty('packages');
    expect(left).toMatchObject({ format: 4, title: 'Versión ', styles: USING.styles });
    expect(left.nodes).toEqual([{ id: 'a', label: 'A', class: 'own' }, { id: 'b', label: 'B' }]);
    expect(left.animate).toMatchObject({ steps: [{ actions: [{ do: 'show', on: ['b'] }] }] });
  });

  it('keeps on taking out a package what the file or another package also gives', () => {
    const own: JsonObject = { ...USING, templates: { service: { tech: 'react' } }, nodes: [{ id: 'a', label: 'A', as: 'service', stroke: 'brand' }, { id: 'b', label: 'B' }], packages: { 'acme/brand': copyOf(1), 'other/look': { version: 1, order: 2, colors: { brand: '#112233' } } } };
    const left = sound(run(own, 'package_edit', { action: 'remove', name: 'acme/brand', force: true }));
    expect(left.nodes).toMatchObject([{ as: 'service', stroke: 'brand' }, {}]);
  });

  it('takes out without force a package that nobody uses', () => {
    const doc: JsonObject = { ...EMPTY, format: 4, packages: { 'acme/brand': copyOf(1) } };
    expect(sound(run(doc, 'package_edit', { action: 'remove', name: 'acme/brand' }))).toEqual({ ...EMPTY, format: 4 });
    expect(run(EMPTY, 'package_edit', { action: 'remove', name: 'acme/brand' }).refused).toMatch(/no existe el paquete/);
    expect(run(EMPTY, 'package_edit', { action: 'remove', name: 'constructor' }).refused).toMatch(/no existe el paquete/);
  });

  it('writes a pack that is read back the same', () => {
    expect(readPack(textOf(1))).toMatchObject({ pack: { name: 'acme/brand', copy: { version: 1, hash: copyOf(1).hash } } });
  });
});

describe('the names that a package gives', () => {
  const doc: JsonObject = { ...EMPTY, format: 4, packages: { 'acme/brand': copyOf(1) }, templates: { box: { tech: 'react' } }, styles: { '.own': { order: 1, weight: 2 } } };

  it('can be the base of a style, by its own name or with that of the package', () => {
    for (const base of ['critical', '.critical', 'brand.critical']) {
      const made = sound(run(doc, 'style_rule', { action: 'set_base', name: '.own', base }));
      expect(made.styles).toMatchObject({ '.own': { class: base.replace(/^\./, ''), weight: 2 } });
    }
  });

  it('are taken: a definition is not renamed to one of them, nor a template made from a box with one', () => {
    expect(run(doc, 'template_define', { action: 'rename', name: 'box', to: 'service' }).refused).toMatch(/ya existe/);
    expect(run({ ...doc, nodes: [{ id: 'a', tech: 'react' }], edges: [] }, 'template_define', { action: 'from_box', id: 'a', name: 'service' }).refused).toMatch(/ya existe/);
  });

  it('stay said when the file takes out its own definition of the same name', () => {
    const over = sound(run({ ...doc, nodes: [{ id: 'a', as: 'service' }, { id: 'b' }] }, 'template_define', { action: 'set', name: 'service', template: { tech: 'react' } }));
    const left = sound(run(over, 'template_define', { action: 'remove', name: 'service' }));
    expect(left.nodes).toMatchObject([{ as: 'service' }, {}]);
  });
});

describe('a template made from a box', () => {
  const er: JsonObject = { type: 'er', entities: [{ id: 'u', name: 'Usuario', fill: '#ffffff', attributes: [{ name: 'id', type: 'int' }] }, { id: 'p', name: 'Pedido', attributes: [] }], relations: [] };

  it('leaves in the box its name, its place and its rows', () => {
    const made = sound(run(er, 'template_define', { action: 'from_box', id: 'u', name: 'table' }));
    expect(made).toMatchObject({ format: 4, templates: { table: { fill: '#ffffff' } } });
    expect((made.entities as JsonObject[])[0]).toEqual({ id: 'u', name: 'Usuario', as: 'table', attributes: [{ name: 'id', type: 'int' }] });
  });

  it('is based on the one that the box had', () => {
    const made = sound(run(FLOW_WITH_TEMPLATE, 'template_define', { action: 'from_box', id: 'a', name: 'strong' }));
    expect(made.templates).toEqual({ service: { icon: 'db' }, strong: { as: 'service', fill: '#ffffff' } });
    expect((made.nodes as JsonObject[])[0]).toEqual({ id: 'a', label: 'A', as: 'strong' });
  });

  it('is refused for a box that is not there, or that has nothing to share', () => {
    expect(run(EMPTY, 'template_define', { action: 'from_box', id: 'zz', name: 'x' }).refused).toMatch(/zz/);
    expect(run(EMPTY, 'template_define', { action: 'from_box', id: 'a', name: 'x' }).refused).toMatch(/no tiene campos/);
  });

  it('goes to what the pages share, or to the page', () => {
    const file: JsonObject = { type: 'pages', format: 4, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'a', fill: '#ffffff' }], edges: [] } }] };
    const shared = sound(run(file, 'template_define', { action: 'from_box', id: 'a', name: 'x', level: 'file' }, 'p'));
    expect(shared.templates).toEqual({ x: { fill: '#ffffff' } });
    expect(shared.pages).toMatchObject([{ diagram: { nodes: [{ id: 'a', as: 'x' }] } }]);
    const own = sound(run(file, 'template_define', { action: 'from_box', id: 'a', name: 'x', level: 'page' }, 'p'));
    expect(own).not.toHaveProperty('templates');
    expect(own.pages).toMatchObject([{ diagram: { templates: { x: {} } } }]);
  });
});
const FLOW_WITH_TEMPLATE: JsonObject = { type: 'flow', format: 4, templates: { service: { icon: 'db' } }, nodes: [{ id: 'a', label: 'A', as: 'service', fill: '#ffffff' }], edges: [] };

describe('a definition with a new name', () => {
  const drop: JsonObject = { durationMs: 500, frames: [{ at: 0, y: -60 }, { at: 100, y: 0 }] };
  const beat: JsonObject = { durationMs: 300, frames: [{ at: 0 }, { at: 50, scale: 1.1 }], burst: 8, burstColor: 'brand' };
  const all: JsonObject = {
    type: 'flow',
    format: 4,
    title: '{{v}} y {{v}}',
    values: { v: '1' },
    colors: { brand: '#c33c00' },
    styles: { '.base': { order: 1, stroke: 'brand' }, '.top': { order: 2, class: 'base', motion: 'beat' } },
    templates: { service: { class: 'top', sub: '{{v}}' }, strong: { as: 'service' } },
    motions: { beat },
    transitions: { drop },
    effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }, { do: 'show', on: ['target'], with: 'drop' }] } },
    nodes: [{ id: 'a', label: 'A {{v}}', as: 'strong' }, { id: 'b', label: 'B', as: 'service' }],
    edges: [{ from: 'a', to: 'b', label: '{{v}}' }],
    animate: { preset: 'scene', steps: [{ label: 'Paso {{v}}', actions: [{ do: 'run', effect: 'alert', on: 'a' }, { do: 'hide', on: ['b'], with: 'drop' }] }] },
    scenarios: [{ id: 's', title: 'Caso', steps: [{ label: 'Uno', actions: [{ do: 'run', effect: 'alert', on: 'b' }] }] }],
  };

  it.each<[string, string, string, RegExp]>([
    ['value_define', 'v', 'release', /\{\{v\}\}/],
    ['template_define', 'service', 'box', /"service"/],
    ['transition_define', 'drop', 'fall', /"drop"/],
    ['effect_define', 'alert', 'ping', /"alert"/],
    ['motion_define', 'beat', 'pulse', /"beat"/],
  ])('%s changes every use of it', (command, name, to, old) => {
    const next = sound(run(all, command, { action: 'rename', name, to }));
    expect(JSON.stringify(next)).not.toMatch(old);
    expect(JSON.stringify(next).length).toBeGreaterThan(JSON.stringify(all).length - 40);
  });

  it('is the same for a colour and for the base of a style', () => {
    expect(JSON.stringify(sound(run(all, 'style_rule', { action: 'rename_color', name: 'brand', to: 'accent' })))).not.toMatch(/"brand"/);
    expect(JSON.stringify(sound(run(all, 'style_rule', { action: 'rename_style', name: '.base', to: '.under' })))).not.toMatch(/"\.?base"/);
  });

  it('is changed in the pages too, but not where a page has one of its own', () => {
    const page = (id: string, more: JsonObject): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a', label: '{{v}}' }], edges: [], ...more } });
    const file: JsonObject = { type: 'pages', format: 4, values: { v: '1' }, pages: [page('p', {}), page('q', { values: { v: '2' } })] };
    const next = sound(run(file, 'value_define', { action: 'rename', name: 'v', to: 'w', level: 'file' }, 'p'));
    expect(next.pages).toMatchObject([{ diagram: { nodes: [{ label: '{{w}}' }] } }, { diagram: { nodes: [{ label: '{{v}}' }], values: { v: '2' } } }]);
  });
});

describe('what the four kinds refuse', () => {
  it('more than the limit of one file', () => {
    const values = Object.fromEntries(Array.from({ length: LOOK_LIMIT }, (_x, i) => [`v${i}`, 'x']));
    expect(run({ ...EMPTY, format: 4, values }, 'value_define', { action: 'set', name: 'more', value: 'x' }).refused).toMatch(new RegExp(String(LOOK_LIMIT)));
    expect(changed(run({ ...EMPTY, format: 4, values }, 'value_define', { action: 'set', name: 'v1', value: 'y' })).values).toMatchObject({ v1: 'y' });
  });

  it('a transition of a state diagram, whose transitions are its connections', () => {
    const state: JsonObject = { type: 'state', states: [{ id: 'a' }, { id: 'b' }], transitions: [{ from: 'a', to: 'b' }] };
    const args = { action: 'set', name: 'drop', durationMs: 500, frames: [{ at: 0, y: -60 }] };
    expect(run(state, 'transition_define', args).refused).toMatch(/diagrama de estados/);
    const file: JsonObject = { type: 'pages', pages: [{ id: 'p', name: 'P', diagram: state }] };
    const made = sound(run(file, 'transition_define', args, 'p'));
    expect(made).toMatchObject({ format: 4, transitions: { drop: { durationMs: 500 } }, pages: [{ diagram: { transitions: state.transitions } }] });
  });

  it('names that lead nowhere, in a template or in an effect', () => {
    expect(run(EMPTY, 'template_define', { action: 'set', name: 'x', template: { as: 'nada' } }).refused).toMatch(/nada/);
    expect(run(EMPTY, 'effect_define', { action: 'set', name: 'x', actions: [{ do: 'play', motion: 'nada', on: 'target' }] }).refused).toMatch(/nada/);
    expect(run({ ...EMPTY, format: 4, templates: { x: { tech: 'nestjs' } } }, 'template_define', { action: 'set', name: 'x', template: { as: 'x' } }).refused).toMatch(/en sí misma/);
    const two = { ...EMPTY, format: 4, templates: { x: { tech: 'nestjs' }, y: { as: 'x' } } };
    expect(run(two, 'template_define', { action: 'set', name: 'x', template: { as: 'y' } }).refused).toMatch(/en sí misma/);
  });

  it('nothing is raised to format 4 by a base that is taken out', () => {
    const two: JsonObject = { ...EMPTY, format: 2, styles: { '.a': { order: 1, weight: 2 } } };
    expect(run(two, 'style_rule', { action: 'set_base', name: '.a', base: null }).doc?.format ?? 2).toBe(2);
  });
});

describe('the edits of a box that takes its fields from a template', () => {
  it('start from the rows that the template gives when they change the ones of the box', () => {
    const health = { id: 'health', method: 'GET', path: '/health' };
    const arch: JsonObject = { type: 'architecture', format: 4, templates: { base: { endpoints: [health] }, service: { as: 'base' } }, nodes: [{ id: 'a', title: 'A', as: 'service' }, { id: 'b', title: 'B', as: 'service' }], edges: [] };
    const next = sound(run(arch, 'endpoint_edit', { action: 'add', box: 'a', id: 'pay', method: 'POST', url: '/pay' }));
    expect(next.templates).toEqual(arch.templates);
    expect(next.nodes).toEqual([{ id: 'a', title: 'A', as: 'service', endpoints: [health, { id: 'pay', method: 'POST', path: '/pay' }] }, { id: 'b', title: 'B', as: 'service' }]);
  });

  const doc: JsonObject = { type: 'flow', format: 4, templates: { service: { fill: '#ffffff', sub: 'Node' } }, nodes: [{ id: 'a', label: 'A', as: 'service' }, { id: 'b', label: 'B', as: 'service' }], edges: [] };

  it('write on the box and leave the template', () => {
    for (const [name, args] of [
      ['set_fields', { ids: ['a'], fields: { sub: 'Otro' } }],
      ['style', { ids: ['a'], fill: '#000000' }],
    ] as const) {
      const next = sound(run(doc, name, args));
      expect(next.templates, name).toEqual(doc.templates);
      expect((next.nodes as JsonObject[])[1], name).toMatchObject({ id: 'b', as: 'service' });
    }
  });
});
