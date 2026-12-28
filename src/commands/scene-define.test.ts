import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { copyPayload, serializeClip, stepsOf, type JsonObject } from '../model/index.js';
import { ICONS_BYTES_MAX, ICONS_MAX, ICON_BYTES_MAX } from 'oak-format/engine/model/limits.js';
import { LOOK_LIMIT } from 'oak-format/engine/specs/look.js';
import { changed, runOn, sound } from '../test-utils/commands.js';
import type { MotionDefineArgs, PacketDefineArgs } from './scene-args.js';
import type { CommandResult } from './types.js';

const motion = (doc: JsonObject, args: MotionDefineArgs, page?: string): CommandResult => runOn(doc, 'motion_define', args, page);
const packet = (doc: JsonObject, args: PacketDefineArgs, page?: string): CommandResult => runOn(doc, 'packet_define', args, page);

const SVG = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';
const LATIDO: JsonObject = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1, shadowColor: 'marca' }] };
const OLD: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };

/** Every place where the names of the movement can be. */
const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: { node: { order: 1, motion: 'latido' }, '.pago': { order: 2, carry: 'pedido' } },
  motions: { latido: LATIDO, otra: { durationMs: 300, frames: [{ at: 0, opacity: 0 }] } },
  packets: { pedido: { color: 'marca', icon: 'own:caja' }, recibo: {} },
  icons: { caja: SVG },
  nodes: [{ id: 'a', label: 'A', motion: 'latido', icon: 'own:caja' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b', carry: 'pedido' }],
  shapes: [{ id: 'nota', kind: 'rect', x: 0, y: 300, motion: 'latido' }, { id: 'dibujo', kind: 'icon', x: 0, y: 400, icon: 'own:caja' }],
  animate: {
    steps: [
      { label: 'Uno', actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], then: [{ do: 'play', motion: 'latido', on: 'b', then: [{ do: 'hide', on: ['a'] }] }] }] },
      { actions: [{ do: 'play', motion: 'latido', on: 'nota' }] },
    ],
  },
};
const text = (doc: JsonObject): string => JSON.stringify(doc);

describe('motion_define', () => {
  it('writes the lights of format 4, and takes them away', () => {
    const lit = sound(motion(FLOW, { action: 'set', name: 'luz', durationMs: 600, ripple: 2, shine: true, burst: 8, burstColor: 'red', burstFigure: 'star' }));
    expect(lit).toMatchObject({ format: 4, motions: { luz: { durationMs: 600, frames: [], ripple: 2, shine: true, burst: 8, burstColor: 'red', burstFigure: 'star' } } });
    expect(sound(motion(lit, { action: 'set', name: 'luz', burst: null, burstColor: null, burstFigure: null })).motions).toMatchObject({ luz: { durationMs: 600, frames: [], ripple: 2, shine: true } });
    expect(motion(FLOW, { action: 'set', name: 'luz', durationMs: 600, burst: 8, burstColor: 'nadie' }).refused).toContain('nadie');
  });

  it('makes one with its points, and writes the format in a file that had none', () => {
    const frames = [{ at: 0, scale: 1 }, { at: 100, scale: 1.2, ease: 'out' as const }];
    const made = motion(OLD, { action: 'set', name: 'latido', durationMs: 600, frames });
    expect(sound(made)).toEqual({ ...OLD, format: 2, motions: { latido: { durationMs: 600, frames } } });
    expect(made.summary).toBe('define la animación latido');
  });

  it('changes only what it is given, and says who sees it', () => {
    const made = motion(FLOW, { action: 'set', name: 'latido', durationMs: 900 });
    expect(sound(made).motions).toEqual({ ...(FLOW.motions as JsonObject), latido: { ...LATIDO, durationMs: 900 } });
    expect(made.touched).toEqual(['a', 'nota']);
    expect(sound(motion(FLOW, { action: 'set', name: 'latido', frames: [{ at: 10, x: 4 }] })).motions).toMatchObject({ latido: { durationMs: 600, frames: [{ at: 10, x: 4 }] } });
  });

  it.each<[string, unknown, RegExp]>([
    ['a new one without points', { name: 'nueva', durationMs: 500 }, /frames: una lista de 1 a 20/],
    ['a new one without its time', { name: 'nueva', frames: [{ at: 0 }] }, /una animación dura de 100ms a 60s/],
    ['points out of order', { name: 'latido', frames: [{ at: 50 }, { at: 20 }] }, /frames\.1\.at.*en orden/],
    ['a property that is not one', { name: 'latido', frames: [{ at: 0, scal: 1 }] }, /frames\.0\.scal.*¿.*scale/],
    ['one that only changes at once', { name: 'latido', frames: [{ at: 0, dash: [1, 1] }] }, /"dash" cambia de golpe/],
    ['a colour that is not there', { name: 'latido', frames: [{ at: 0, shadowColor: 'marc' }] }, /shadowColor: no existe el color "marc"/],
    ['the name of a movement of Oak', { name: 'dot', durationMs: 500, frames: [{ at: 0 }] }, /"dot" ya es un movimiento de Oak/],
    ['a name that is not one', { name: 'Mi Latido', durationMs: 500, frames: [{ at: 0 }] }, /nombre "Mi Latido"/],
    ['something that nothing it is used on can do', { name: 'latido', frames: [{ at: 0, fill: 'red' }] }, /"fill" no se anima en una forma/],
  ])('refuses %s', (_, args, why) => {
    const { refused } = runOn(FLOW, 'motion_define', { action: 'set', ...(args as JsonObject) });
    expect(refused).toMatch(/^motion_define: /);
    expect(refused).toMatch(why);
  });

  it('renames it in its place and in all that uses it, at any depth', () => {
    const renamed = motion(FLOW, { action: 'rename', name: 'latido', to: 'pulso' });
    const doc = sound(renamed);
    expect(Object.keys(doc.motions as JsonObject)).toEqual(['pulso', 'otra']);
    expect(doc).toEqual(JSON.parse(text(FLOW).replaceAll('"latido"', '"pulso"')));
    expect(renamed.touched).toEqual(['a', 'nota']);
    expect(motion(FLOW, { action: 'rename', name: 'latido', to: 'otra' }).refused).toMatch(/ya existe otra/);
    expect(motion(FLOW, { action: 'rename', name: 'latido', to: 'glow' }).refused).toMatch(/ya es un movimiento de Oak/);
    expect(motion(FLOW, { action: 'rename', name: 'latid', to: 'x' }).refused).toMatch(/no existe la animación "latid".*latido/);
  });

  it('does not take it out while something uses it, unless it is forced', () => {
    expect(motion(FLOW, { action: 'remove', name: 'latido' }).refused).toBe('motion_define: latido está en uso: style node, a, nota, paso 0, paso 1. Usa force: true para quitar también esos usos.');
    expect(sound(motion(FLOW, { action: 'remove', name: 'otra' })).motions).toEqual({ latido: LATIDO });
    const forced = motion(FLOW, { action: 'remove', name: 'latido', force: true });
    const doc = sound(forced);
    expect(text(doc)).not.toContain('latido');
    expect(doc.styles).toEqual({ '.pago': { order: 2, carry: 'pedido' }, node: { order: 1 } });
    expect(stepsOf(doc)).toEqual([{ label: 'Uno', actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], then: [{ do: 'hide', on: ['a'] }] }] }]);
    expect(forced.summary).toBe('borra latido (quita 2 acciones que ya no tenían qué hacer)');
  });

  it('refuses one more than the limit', () => {
    const full: JsonObject = { ...OLD, format: 2, motions: Object.fromEntries(Array.from({ length: LOOK_LIMIT }, (_, i) => [`m${i}`, LATIDO])), colors: { marca: '#c33c00' } };
    expect(motion(full, { action: 'set', name: 'otra', durationMs: 300, frames: [{ at: 0 }] }).refused).toBe('un archivo admite hasta 100 animaciones');
    expect(sound(motion(full, { action: 'set', name: 'm3', durationMs: 300 })).motions).toMatchObject({ m3: { durationMs: 300 } });
  });
});

describe('packet_define', () => {
  it('makes a packet, changes only what it is given, and null takes a field out', () => {
    expect(sound(packet(OLD, { action: 'set_packet', name: 'pedido', packet: {} }))).toEqual({ ...OLD, format: 2, packets: { pedido: {} } });
    const doc = sound(packet(FLOW, { action: 'set_packet', name: 'pedido', packet: { label: 'Pedido', size: 20, color: null } }));
    expect(doc.packets).toEqual({ pedido: { icon: 'own:caja', label: 'Pedido', size: 20 }, recibo: {} });
  });

  it.each<[string, JsonObject, RegExp]>([
    ['a size out of range', { size: 99 }, /size va de 6 a 64/],
    ['a shape that is not one', { shape: 'star' }, /shape: circle, square/],
    ['a colour that is not there', { textColor: 'marco' }, /textColor: no existe el color "marco"/],
    ['an own icon that is not there', { icon: 'own:cajas' }, /icon: no existe el ícono propio "cajas".*caja/],
    ['an icon that is not one', { icon: 'zz:zz' }, /zz:zz/],
    ['a field that is not one', { colour: 'red' }, /"colour" no va aquí.*color/],
  ])('refuses %s', (_, fields, why) => {
    expect(runOn(FLOW, 'packet_define', { action: 'set_packet', name: 'pedido', packet: fields }).refused).toMatch(why);
  });

  it('renames a packet in the connections, the styles and the actions', () => {
    const doc = sound(packet(FLOW, { action: 'rename_packet', name: 'pedido', to: 'orden' }));
    expect(doc).toEqual(JSON.parse(text(FLOW).replaceAll('"pedido"', '"orden"')));
    expect(packet(FLOW, { action: 'rename_packet', name: 'pedido', to: 'recibo' }).refused).toMatch(/ya existe recibo/);
  });

  it('takes a packet out when nothing uses it, or by force with its journeys', () => {
    expect(packet(FLOW, { action: 'remove_packet', name: 'pedido' }).refused).toMatch(/pedido está en uso: style \.pago, a -> b, paso 0\./);
    const doc = sound(packet(FLOW, { action: 'remove_packet', name: 'pedido', force: true }));
    expect(text(doc)).not.toContain('pedido');
    expect(stepsOf(doc)[0]).toEqual({ label: 'Uno', actions: [{ do: 'play', motion: 'latido', on: 'b', then: [{ do: 'hide', on: ['a'] }] }] });
    expect(sound(packet(FLOW, { action: 'remove_packet', name: 'recibo' })).packets).toEqual({ pedido: { color: 'marca', icon: 'own:caja' } });
  });
});

describe('packet_define: own icons', () => {
  it('keeps the text of the file as it is, to use it as own:name', () => {
    const doc = sound(packet(OLD, { action: 'set_icon', name: 'caja', svg: SVG }));
    expect(doc).toEqual({ ...OLD, format: 2, icons: { caja: SVG } });
    expect(sound(runOn(doc, 'set_fields', { ids: ['a'], fields: { icon: 'own:caja' } })).nodes).toMatchObject([{ id: 'a', icon: 'own:caja' }, {}]);
    expect(sound(runOn(doc, 'add_node', { label: 'C', icon: 'own:caja' })).nodes).toMatchObject([{}, {}, { icon: 'own:caja' }]);
  });

  it('refuses what is not a drawing that is safe, and what weighs too much', () => {
    const set = (svg: string): string | undefined => packet(OLD, { action: 'set_icon', name: 'caja', svg }).refused;
    expect(set('hola')).toMatch(/texto de un archivo \.svg/);
    expect(set(`<svg viewBox="0 0 8 8"><script>alert(1)</script></svg>`)).toMatch(/^packet_define: /);
    expect(set(SVG.replace('<path', `<!--${'x'.repeat(ICON_BYTES_MAX)}--><path`))).toMatch(/hasta 32 KB/);
    const icons = (count: number, svg: string): JsonObject => ({ ...OLD, format: 2, icons: Object.fromEntries(Array.from({ length: count }, (_, i) => [`i${i}`, svg])) });
    expect(packet(icons(ICONS_MAX, SVG), { action: 'set_icon', name: 'caja', svg: SVG }).refused).toMatch(/hasta 40 íconos/);
    const heavy = SVG.replace('<path', `<!--${'x'.repeat(ICON_BYTES_MAX - 100)}--><path`);
    expect(packet(icons(Math.floor(ICONS_BYTES_MAX / heavy.length), heavy), { action: 'set_icon', name: 'caja', svg: heavy }).refused).toMatch(/suman hasta 256 KB/);
  });

  it('renames it in the boxes, the shapes and the packets', () => {
    expect(sound(packet(FLOW, { action: 'rename_icon', name: 'caja', to: 'paquete' }))).toEqual(JSON.parse(text(FLOW).replaceAll('own:caja', 'own:paquete').replace('"caja"', '"paquete"')));
  });

  it('takes it out by force, with the free shapes that are only that icon', () => {
    expect(packet(FLOW, { action: 'remove_icon', name: 'caja' }).refused).toMatch(/caja está en uso: packet pedido, a, dibujo\./);
    const doc = sound(packet(FLOW, { action: 'remove_icon', name: 'caja', force: true }));
    expect(doc).not.toHaveProperty('icons');
    expect(text(doc)).not.toContain('caja');
    expect(doc.shapes).toEqual([{ id: 'nota', kind: 'rect', x: 0, y: 300, motion: 'latido' }]);
  });
});

describe('the levels of a file with pages', () => {
  const page = (id: string, more: JsonObject): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'n', label: 'N', motion: 'latido' }], edges: [], ...more } });
  const PAGES: JsonObject = {
    type: 'pages',
    format: 2,
    motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }] } },
    pages: [page('uno', {}), page('dos', { motions: { latido: { durationMs: 100, frames: [{ at: 0, scale: 2 }] }, propia: { durationMs: 100, frames: [{ at: 0 }] } } })],
  };

  it('works where the name is, in the page for a new one, and where it is told', () => {
    const shared = sound(motion(PAGES, { action: 'set', name: 'latido', durationMs: 700 }, 'uno'));
    expect(shared).toMatchObject({ motions: { latido: { durationMs: 700 } }, pages: PAGES.pages });
    const own = sound(motion(PAGES, { action: 'set', name: 'latido', durationMs: 700 }, 'dos'));
    expect(own).toMatchObject({ motions: PAGES.motions, pages: [{}, { diagram: { motions: { latido: { durationMs: 700 } } } }] });
    const pack: PacketDefineArgs = { action: 'set_packet', name: 'pedido', packet: {} };
    expect(sound(packet(PAGES, pack, 'uno'))).toMatchObject({ pages: [{ diagram: { packets: { pedido: {} } } }, {}] });
    expect(sound(packet(PAGES, { ...pack, level: 'file' }, 'uno'))).toMatchObject({ packets: { pedido: {} } });
    expect(sound(motion(PAGES, { action: 'set', name: 'latido', durationMs: 200, frames: [{ at: 0, x: 1 }], level: 'page' }, 'uno'))).toMatchObject({ motions: PAGES.motions, pages: [{ diagram: { motions: { latido: { durationMs: 200 } } } }, {}] });
  });

  it('renames and takes out only what uses that level', () => {
    const renamed = sound(motion(PAGES, { action: 'rename', name: 'latido', to: 'pulso', level: 'file' }));
    expect(renamed).toMatchObject({ motions: { pulso: {} }, pages: [{ diagram: { nodes: [{ motion: 'pulso' }] } }, { diagram: { nodes: [{ motion: 'latido' }] } }] });
    expect(motion(PAGES, { action: 'remove', name: 'latido', level: 'file' }).refused).toMatch(/en uso: uno: n\./);
    const back = sound(motion(PAGES, { action: 'remove', name: 'latido' }, 'dos'));
    expect(back).toMatchObject({ pages: [{}, { diagram: { motions: { propia: {} }, nodes: [{ motion: 'latido' }] } }] });
    expect(motion(PAGES, { action: 'remove', name: 'propia', level: 'file' }).refused).toMatch(/no existe la animación "propia"/);
  });
});

describe('what is copied takes its movement with it', () => {
  it('brings the animations, the packets and the icons that it uses, with their colours', () => {
    const clip = copyPayload(FLOW, ['a', 'b'], {});
    if (!clip) throw new Error('nada que copiar');
    const doc = sound(runOn(OLD, 'paste', { clip: serializeClip(clip), x: 0, y: 0 }));
    expect(doc).toMatchObject({ format: 2, colors: FLOW.colors, motions: { latido: LATIDO }, packets: { pedido: (FLOW.packets as JsonObject).pedido }, icons: FLOW.icons });
    expect(Object.keys(doc.motions as JsonObject)).toEqual(['latido']);
    expect(Object.keys(doc.packets as JsonObject)).toEqual(['pedido']);
  });
});

it('a file made with the commands is the same after writing it as .oak', () => {
  const doc = [
    ['motion_define', { action: 'set', name: 'latido', durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1, ease: [0.2, 0.9, 0.3, 1.2] }] }],
    ['packet_define', { action: 'set_icon', name: 'caja', svg: SVG }],
    ['packet_define', { action: 'set_packet', name: 'pedido', packet: { label: 'Pedido', icon: 'own:caja', trail: true } }],
  ].reduce<JsonObject>((file, [name, args]) => changed(runOn(file, String(name), args)), OLD);
  expect(parseOak(toOak(doc)).data).toEqual(doc);
});
