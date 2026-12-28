import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { WIRE_CONTROLS } from 'oak-format/engine/dsl/vocab.js';
import { WireframeSpecSchema } from 'oak-format/engine/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { partKind, PARTS } from './index.js';
import { CONTROLS, isWireKind, moveControl, WIRE_KINDS, wireframe } from './wireframe.js';

const doc = (): JsonObject => ({
  type: 'wireframe',
  title: 'App',
  screens: [
    {
      title: 'Inicio',
      elements: [
        { kind: 'title', text: 'Hola' },
        { kind: 'row', children: [{ kind: 'button', text: 'A' }, { kind: 'button', text: 'B' }] },
        { kind: 'card', text: 'Resumen' },
      ],
    },
    { title: 'Pago', elements: [{ kind: 'text', text: 'Total' }] },
  ],
});

const kinds = (d: JsonObject, list: string): string[] => objects(getAt(d, list)).map((o) => `${String(o.kind)}${typeof o.text === 'string' ? `:${o.text}` : ''}`);

const valid = (input: JsonObject): boolean => WireframeSpecSchema.safeParse(input).success;

describe('wireframe parts', () => {
  it('keeps the control list equal to the server schema', () => {
    expect(WIRE_CONTROLS).toEqual([...WIRE_KINDS]);
    expect(Object.keys(CONTROLS).sort()).toEqual([...WIRE_KINDS].sort());
  });

  it('is registered and knows its roles and names', () => {
    expect(partKind(doc())).toBe('wireframe');
    expect(PARTS.wireframe).toBe(wireframe);
    expect(wireframe.role(doc(), '')).toBe('root');
    expect(wireframe.role(doc(), 'screens.1')).toBe('screen');
    expect(wireframe.role(doc(), 'screens.0.elements.1.children.0')).toBe('control');
    expect(wireframe.role(doc(), 'screens.0.elements.9')).toBeUndefined();
    expect(wireframe.role(doc(), 'screens.0.elements')).toBeUndefined();
    expect(wireframe.name(doc(), 'screens.0.elements.1.children.1')).toBe('Botón · B');
    expect(wireframe.name(doc(), 'screens.0.elements.1')).toBe('Fila');
    expect(wireframe.name(doc(), 'screens.1')).toBe('Pago');
  });

  it('offers every control in groups plus a screen', () => {
    const keys = wireframe.palette.map((p) => p.key);
    expect(keys).toHaveLength(WIRE_KINDS.length + 1);
    expect(new Set(keys)).toEqual(new Set([...WIRE_KINDS, 'screen']));
    expect(new Set(wireframe.palette.map((p) => p.group))).toEqual(new Set(['Contenedores', 'Navegación', 'Texto', 'Formularios', 'Medios', 'Datos', 'Pantallas']));
    expect(wireframe.palette.find((p) => p.key === 'button')?.thumb).toBe('wire-button');
    expect(wireframe.palette.every((p) => p.key === 'screen' || isWireKind(p.key))).toBe(true);
  });

  it('inserts into a selected container, after a selected control, into a selected screen or at the end', () => {
    const into = wireframe.add(doc(), 'button', ['screens.0.elements.1']);
    expect(into?.paths).toEqual(['screens.0.elements.1.children.2']);
    expect(getAt(into?.doc ?? {}, 'screens.0.elements.1.children.2.text')).toBe('Botón');
    const empty = wireframe.add(doc(), 'text', ['screens.0.elements.2']);
    expect(empty?.paths).toEqual(['screens.0.elements.2.children.0']);
    const after = wireframe.add(doc(), 'link', ['screens.0.elements.1.children.0']);
    expect(after?.paths).toEqual(['screens.0.elements.1.children.1']);
    expect(kinds(after?.doc ?? {}, 'screens.0.elements.1.children')).toEqual(['button:A', 'link:Ver más', 'button:B']);
    expect(wireframe.add(doc(), 'title', ['screens.0'])?.paths).toEqual(['screens.0.elements.3']);
    expect(wireframe.add(doc(), 'table', [])?.paths).toEqual(['screens.1.elements.1']);
    expect(wireframe.add(doc(), 'nope', [])).toBeUndefined();
  });

  it('adds screens after the selected one with a visible title', () => {
    const r = wireframe.add(doc(), 'screen', ['screens.0.elements.1.children.0']);
    expect(r?.paths).toEqual(['screens.1']);
    expect(getAt(r?.doc ?? {}, 'screens.1.title')).toBe('Pantalla 3');
    expect(objects(getAt(r?.doc ?? {}, 'screens'))).toHaveLength(3);
    expect(wireframe.add(doc(), 'screen', [])?.paths).toEqual(['screens.2']);
  });

  it('gives every new control and screen fields that the server schema accepts', () => {
    expect(valid(doc())).toBe(true);
    expect(valid({ ...doc(), screens: [] })).toBe(true);
    for (const key of [...WIRE_KINDS, 'screen']) {
      const r = wireframe.add(doc(), key, ['screens.1']);
      expect(r, key).toBeDefined();
      expect(valid(r?.doc ?? {}), key).toBe(true);
    }
    const a = wireframe.add(doc(), 'row', [])?.doc ?? {};
    const b = wireframe.add(a, 'row', [])?.doc ?? {};
    expect(objectAt(b, 'screens.1.elements.1')).not.toBe(objectAt(b, 'screens.1.elements.2'));
    expect(CONTROLS.row.seed.kind).toBeUndefined();
  });

  it('removes controls with their children and screens but never the last screen', () => {
    const r = wireframe.remove(doc(), ['screens.0.elements.1', 'screens.0.elements.1.children.0']);
    expect(kinds(r, 'screens.0.elements')).toEqual(['title:Hola', 'card:Resumen']);
    expect(objects(wireframe.remove(doc(), ['screens.1']).screens)).toHaveLength(1);
    expect(wireframe.remove(doc(), ['screens.0', 'screens.1'])).toEqual(doc());
    expect(wireframe.remove(doc(), [''])).toEqual(doc());
  });

  it('duplicates controls and screens right after themselves', () => {
    const c = wireframe.duplicate(doc(), ['screens.0.elements.1.children.0']);
    expect(c?.paths).toEqual(['screens.0.elements.1.children.1']);
    expect(kinds(c?.doc ?? {}, 'screens.0.elements.1.children')).toEqual(['button:A', 'button:A', 'button:B']);
    const s = wireframe.duplicate(doc(), ['screens.0']);
    expect(s?.paths).toEqual(['screens.1']);
    expect(getAt(s?.doc ?? {}, 'screens.1.title')).toBe('Inicio');
    expect(wireframe.duplicate(doc(), [''])).toBeUndefined();
  });

  it('moves controls within and across containers and screens', () => {
    const reorder = moveControl(doc(), 'screens.0.elements.0', 'screens.0', 3);
    expect(reorder?.paths).toEqual(['screens.0.elements.2']);
    expect(kinds(reorder?.doc ?? {}, 'screens.0.elements')).toEqual(['row', 'card:Resumen', 'title:Hola']);
    const into = moveControl(doc(), 'screens.0.elements.0', 'screens.0.elements.1', 1);
    expect(into?.paths).toEqual(['screens.0.elements.0.children.1']);
    expect(kinds(into?.doc ?? {}, 'screens.0.elements.0.children')).toEqual(['button:A', 'title:Hola', 'button:B']);
    const card = moveControl(doc(), 'screens.0.elements.1.children.1', 'screens.0.elements.2', 0);
    expect(card?.paths).toEqual(['screens.0.elements.2.children.0']);
    const other = moveControl(doc(), 'screens.0.elements.1', 'screens.1', 0);
    expect(other?.paths).toEqual(['screens.1.elements.0']);
    expect(kinds(other?.doc ?? {}, 'screens.1.elements')).toEqual(['row', 'text:Total']);
    expect(kinds(other?.doc ?? {}, 'screens.0.elements')).toEqual(['title:Hola', 'card:Resumen']);
  });

  it('refuses moves into itself, its descendants, non-containers and in-place drops', () => {
    expect(moveControl(doc(), 'screens.0.elements.1', 'screens.0.elements.1', 0)).toBeUndefined();
    expect(moveControl(doc(), 'screens.0.elements.1', 'screens.0.elements.1.children.0', 0)).toBeUndefined();
    expect(moveControl(doc(), 'screens.0.elements.2', 'screens.0.elements.0', 0)).toBeUndefined();
    expect(moveControl(doc(), 'screens.0.elements.1', 'screens.0', 1)).toBeUndefined();
    expect(moveControl(doc(), 'screens.0.elements.1', 'screens.0', 2)).toBeUndefined();
    expect(moveControl(doc(), 'screens.0', 'screens.1', 0)).toBeUndefined();
  });

  it('round-trips an edit through the .oak codec', () => {
    const added = wireframe.add(doc(), 'row', ['screens.0.elements.2'])?.doc ?? {};
    const edited = moveControl(added, 'screens.0.elements.0', 'screens.0.elements.2.children.0', 0)?.doc ?? {};
    expect(getAt(edited, 'screens.0.elements.1.children.0.children.0.kind')).toBe('title');
    const text = toOak(edited);
    expect(text).toContain('screen');
    expect(parseOak(text).data).toEqual(edited);
  });
});
