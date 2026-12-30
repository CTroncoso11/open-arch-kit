import { describe, expect, it } from 'vitest';
import { getAt, type JsonObject } from '../model/index.js';
import { newKeysOf } from 'oak-format/engine/model/look/pieces.js';
import { lookKeys, type DressRole, type LookRole } from 'oak-format/engine/model/look/table.js';
import { runOn, sound } from '../test-utils/commands.js';
import { commandByName } from './registry.js';

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  shapes: [{ id: 'nota', kind: 'rect', x: 0, y: 300, width: 80, height: 40 }, { id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 90, y2: 9 }],
};
const MOVED: JsonObject = {
  ...FLOW,
  format: 2,
  colors: { marca: '#c33c00' },
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }] }, brillo: { durationMs: 600, frames: [{ at: 0, opacity: 0.3 }] } },
  packets: { pedido: {} },
};
const RELATED: JsonObject = { type: 'er', entities: [{ id: 'u' }, { id: 'v' }], relations: [{ from: 'u', to: 'v' }] };

const style = (doc: JsonObject, id: string, look: JsonObject): JsonObject => sound(runOn(doc, 'style', { ids: [id], ...look }));
const refusal = (doc: JsonObject, id: string, look: JsonObject): string | undefined => runOn(doc, 'style', { ids: [id], ...look }).refused;
const SHADOW: JsonObject = { shadowColor: '#112233', shadowX: -4, shadowY: 8, shadowBlur: 20, shadowOpacity: 0.4 };

/** A good value for each property. */
const GOOD: JsonObject = {
  ...SHADOW,
  fill: '#fde8e8',
  fillTo: 'amber',
  fillAngle: 45,
  stroke: 'red',
  radius: 12,
  textColor: 'blue',
  font: 'mono',
  fontSize: 14,
  align: 'left',
  valign: 'top',
  shadow: 'deep',
  line: 'dashed',
  dash: [6, 3],
  weight: 2.5,
  opacity: 0.5,
  color: 'teal',
  start: 'circle',
  end: 'none',
  headSize: 2,
  route: 'curved',
  motion: 'brillo',
  travel: 'both',
  every: 900,
  carry: 'pedido',
  figure: 'hexagon',
  glow: 8,
  glowColor: 'teal',
  subColor: 'gray',
  iconColor: 'red',
  iconFill: '#00000022',
  titleFill: '#ffffff80',
  titleCase: 'plain',
  titlePlace: 'above',
  rotate: 12,
  scale: 1.5,
  shiftX: 10,
  shiftY: -10,
  corner: 16,
  labelFill: '#ffffff',
  labelStroke: 'gray',
  labelColor: 'blue',
  labelFont: 'mono',
  labelSize: 11,
};
/** The format that the file needs for a property. */
const formatFor = (role: DressRole, key: string): number => (newKeysOf(role).includes(key) ? 5 : 2);

describe('style: the look of Oak 2', () => {
  it.each<[LookRole, JsonObject, string, string]>([
    ['node', MOVED, 'a', 'nodes.0'],
    ['edge', MOVED, 'a->b', 'edges.0'],
    ['shape', MOVED, 'nota', 'shapes.0'],
    ['arrow', MOVED, 'flecha', 'shapes.1'],
    ['relation', { ...RELATED, format: 2, motions: MOVED.motions ?? {}, packets: MOVED.packets ?? {} }, 'relations.0', 'relations.0'],
  ])('writes every property that a style can give to a %s, and null takes each one out', (role, doc, id, path) => {
    for (const key of lookKeys(role)) {
      const value = role === 'shape' && key === 'fill' ? true : key === 'speed' ? 'slow' : (GOOD[key] ?? null);
      const next = style(doc, id, { [key]: value });
      expect(getAt(next, path), key).toEqual({ ...(getAt(doc, path) as JsonObject), [key]: value });
      expect(next.format, key).toBe(formatFor(role, key));
      expect(style(next, id, { [key]: null }), key).toEqual({ ...doc, format: formatFor(role, key) });
    }
  });

  it.each<[string, DressRole, JsonObject, string, string]>([
    ['lane', 'zone', { type: 'flow', lanes: [{ id: 'l' }], nodes: [{ id: 'a', lane: 'l' }] }, 'l', 'lanes.0'],
    ['zone', 'zone', { type: 'architecture', zones: [{ id: 'z', nodes: ['a'] }], nodes: [{ id: 'a' }] }, 'z', 'zones.0'],
    ['namespace', 'zone', { type: 'class', namespaces: [{ id: 'n', classes: ['A'] }], classes: [{ id: 'A' }] }, 'n', 'namespaces.0'],
    ['participant', 'piece', { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b' }] }, 'a', 'participants.0'],
    ['message', 'link', { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b' }] }, 'steps.0', 'steps.0'],
    ['task', 'piece', { type: 'gantt', sections: [{ title: 'S', tasks: [{ id: 't', title: 'T', start: '2026-01-05', end: '2026-01-09' }] }] }, 't', 'sections.0.tasks.0'],
    ['section', 'zone', { type: 'gantt', sections: [{ title: 'S', tasks: [{ id: 't', title: 'T', start: '2026-01-05', end: '2026-01-09' }] }] }, 'sections.0', 'sections.0'],
    ['idea', 'piece', { type: 'mindmap', root: { label: 'R', children: [{ label: 'H' }] } }, 'root.children.0', 'root.children.0'],
    ['flow', 'link', { type: 'sankey', nodes: [{ id: 'a' }, { id: 'b' }], links: [{ from: 'a', to: 'b', value: 3 }] }, 'links.0', 'links.0'],
  ])('writes every property that a %s can have', (_, role, bare, id, path) => {
    // `motion` names an animation of the file.
    const doc: JsonObject = { ...bare, motions: MOVED.motions ?? {} };
    for (const key of lookKeys(role)) {
      const next = runOn(doc, 'style', { ids: [id], [key]: GOOD[key] ?? null });
      expect(next.refused, key).toBeUndefined();
      expect(getAt(next.doc ?? {}, `${path}.${key}`), key).toEqual(GOOD[key]);
      expect(next.doc?.format, key).toBe(5);
    }
  });

  it('moves the label of a message, in every format, and only of a message', () => {
    const doc: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b', label: 'va' }] };
    const moved = style(doc, 'steps.0', { labelAt: 0.25 });
    expect(moved).toEqual({ ...doc, steps: [{ from: 'a', to: 'b', label: 'va', labelAt: 0.25 }] });
    expect(style(moved, 'steps.0', { labelAt: null })).toEqual(doc);
    expect(runOn(FLOW, 'style', { ids: ['a'], labelAt: 0.25 }).refused).toMatch(/labelAt no aplica/);
  });

  it('takes them all as arguments', () => {
    const known = Object.keys(commandByName('style')?.toolShape ?? {});
    for (const role of ['node', 'edge', 'relation', 'shape', 'arrow', 'zone', 'piece', 'link'] as const) expect(known).toEqual(expect.arrayContaining([...lookKeys(role)]));
  });

  it('writes the format in a file that had none', () => {
    expect(style(FLOW, 'a', SHADOW)).toEqual({ ...FLOW, format: 2, nodes: [{ id: 'a', label: 'A', ...SHADOW }, { id: 'b', label: 'B' }] });
    expect(style(FLOW, 'a->b', { dash: [6, 3] })).toMatchObject({ format: 2, edges: [{ dash: [6, 3] }] });
    expect(style(FLOW, 'a', { shadow: 'soft' })).not.toHaveProperty('format');
  });

  it.each<[string, string, JsonObject, RegExp]>([
    ['an animation that is not there', 'a', { motion: 'latdo' }, /^style: motion: no existe la animación "latdo".*latido/],
    ['a packet that is not there', 'a->b', { carry: 'x' }, /^style: carry: no existe el paquete "x"/],
    ['a colour that is not there', 'a', { fillTo: 'marcas' }, /^style: fillTo: no existe el color "marcas".*marca/],
    ['the movement of a line in a box', 'a', { motion: 'dot' }, /dashes, dot y glow son de las conexiones/],
    ['an animation that a line cannot show', 'a->b', { motion: 'latido' }, /"scale" no se anima en una conexión/],
    ['a packet in a box', 'a', { carry: 'pedido' }, /carry no aplica a a \(flow\)/],
    ['a gradient in a line', 'a->b', { fillTo: 'red' }, /fillTo no aplica a a->b \(flow\)/],
    ['a dash that is not one', 'a->b', { dash: [4] }, /dash: una lista/],
    ['corners that a box does not take', 'a', { radius: 65 }, /radius va de 0 a 64/],
    ['times without a whole number', 'a->b', { every: 900.5 }, /every: un tiempo de 200ms a 60s/],
  ])('refuses %s', (_, id, look, why) => {
    expect(refusal(MOVED, id, look)).toMatch(why);
  });

  it('keeps the bigger corners of a free shape', () => {
    expect(style(FLOW, 'nota', { radius: 200 })).toMatchObject({ shapes: [{ radius: 200 }, {}] });
  });

  it('refuses what does not go together in one connection, also with what it already had', () => {
    const dotted = style(MOVED, 'a->b', { motion: 'dot' });
    expect(refusal(dotted, 'a->b', { carry: 'pedido' })).toMatch(/carry no se usa junto a motion: dot/);
    expect(style(dotted, 'a->b', { carry: 'pedido', motion: null })).toMatchObject({ edges: [{ carry: 'pedido' }] });
    const fast = style(MOVED, 'a->b', { speed: 'fast' });
    expect(refusal(fast, 'a->b', { motion: 'brillo' })).toMatch(/speed no cambia una animación propia/);
    expect(style(fast, 'a->b', { motion: 'brillo', speed: null })).toMatchObject({ edges: [{ motion: 'brillo' }] });
  });

  it('says what each kind of element takes', () => {
    const help = refusal(RELATED, 'u', { route: 'curved' });
    expect(help).toMatch(/Nodos de flow[^·]*fillTo[^·]*motion/);
    expect(help).toMatch(/relaciones er:[^·]*headSize[^·]*carry/);
  });
});

it('a box and a free shape take an own icon only when the file has it', () => {
  const icons: JsonObject = { ...FLOW, format: 2, icons: { caja: '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>' } };
  expect(sound(runOn(icons, 'set_fields', { ids: ['a'], fields: { icon: 'own:caja' } }))).toMatchObject({ nodes: [{ icon: 'own:caja' }, {}] });
  expect(runOn(icons, 'set_fields', { ids: ['a'], fields: { icon: 'own:cajas' } }).refused).toMatch(/^set_fields: icon: no existe el ícono propio "cajas".*caja/);
  expect(runOn(icons, 'add_node', { label: 'C', icon: 'own:x' }).refused).toMatch(/^add_node: no existe el ícono propio "x"/);
  expect(sound(runOn(icons, 'add_node', { shape: 'icon', icon: 'own:caja' })).shapes).toMatchObject([{}, {}, { kind: 'icon', icon: 'own:caja' }]);
  expect(runOn(icons, 'add_node', { shape: 'icon', icon: 'own:x' }).refused).toMatch(/no existe el ícono propio "x"/);
});
