import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { loadSource } from '../../source.js';
import type { FlowSpec } from 'oak-format/engine/types.js';
import { detectFormat, importDiagram } from '../index.js';
import { importExcalidraw } from './index.js';

const FIXTURE = readFileSync(join(import.meta.dirname, 'pedido.excalidraw'), 'utf8');

function flow(text: string): { spec: FlowSpec; losses: string[] } {
  const { data, losses } = importExcalidraw(text);
  const spec = parseDiagram(data);
  if (spec.type !== 'flow') throw new Error(`se esperaba flow, llegó ${spec.type}`);
  return { spec, losses };
}

interface Element {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  [key: string]: unknown;
}

const box = (id: string, type: string, x: number, y: number, extra: Record<string, unknown> = {}): Element => ({ id, type, x, y, width: 120, height: 60, ...extra });
const label = (id: string, containerId: string | null, text: string, x = 0, y = 0): Element => ({ id, type: 'text', x, y, width: 80, height: 25, text, originalText: text, containerId });
const scene = (elements: readonly object[], type = 'excalidraw'): string => JSON.stringify({ type, version: 2, source: 'test', elements, appState: {}, files: {} });

describe('Excalidraw → flow', () => {
  const { spec, losses } = flow(FIXTURE);

  it('turns shapes joined by arrows into nodes with slug ids, kinds, labels and colours', () => {
    expect(spec.nodes.map((n) => [n.id, n.kind, n.label])).toEqual([
      ['recibir-pedido', 'action', 'Recibir pedido'],
      ['stock-disponible', 'decision', '¿Stock disponible?'],
      ['despachar', 'action', 'Despachar'],
      ['avisar-al-cliente', 'action', 'Avisar al cliente'],
      ['fin', 'action', 'Fin'],
    ]);
    expect(spec.nodes.find((n) => n.id === 'stock-disponible')?.fill).toBe('#ffec99');
    expect(spec.nodes.find((n) => n.id === 'despachar')?.stroke).toBe('#1971c2');
    expect(spec.nodes.find((n) => n.id === 'recibir-pedido')?.stroke).toBeUndefined();
  });

  it('keeps bound arrows as edges with labels, arrowheads and line style', () => {
    expect(spec.edges).toEqual([
      { from: 'recibir-pedido', to: 'stock-disponible', kind: 'flow' },
      { from: 'stock-disponible', to: 'despachar', label: 'sí', kind: 'flow' },
      { from: 'stock-disponible', to: 'avisar-al-cliente', label: 'no', kind: 'flow', line: 'dashed', weight: 'thick' },
      { from: 'avisar-al-cliente', to: 'fin', kind: 'both' },
    ]);
  });

  it('moves the scene so its top-left element sits at 20,20', () => {
    expect(spec.positions).toEqual({
      'recibir-pedido': { x: 180, y: 130 },
      'stock-disponible': { x: 420, y: 110 },
      despachar: { x: 680, y: 130 },
      'avisar-al-cliente': { x: 420, y: 290 },
      fin: { x: 460, y: 430 },
    });
  });

  it('keeps free text, the half-bound arrow and the unbound rectangle as shapes', () => {
    expect(spec.shapes).toEqual([
      { id: 's1', kind: 'text', x: 180, y: 20, text: 'Proceso de pedidos\n(versión 1)', fill: false },
      { id: 's2', kind: 'arrow', x: 760, y: 194, x2: 840, y2: 254, fill: false },
      { id: 's3', kind: 'rect', x: 20, y: 330, width: 140, height: 80, text: 'Notas', color: '#2f9e44', fill: true, group: 'g1' },
    ]);
  });

  it('reports what it could not carry over, once per kind', () => {
    expect(losses).toEqual([
      'Elipse convertida en acción',
      'Flecha sin nodo en ambos extremos: queda como flecha libre',
      'Puntos intermedios de una flecha libre omitidos',
      'Trazos a mano alzada omitidos',
      'Tipografía, grosor de trazo, estilo a mano (roughness) y tamaño de los nodos no se conservan.',
    ]);
  });

  it('renders', async () => {
    const out = await renderDiagram(spec);
    expect(out.svg).toContain('Avisar al cliente');
    expect(out.svg).toContain('Notas');
  });

  it('counts repeated losses and drops images and frames', () => {
    const { losses: l } = flow(
      scene([
        box('a', 'rectangle', 0, 0, { angle: 0.5 }),
        box('b', 'rectangle', 300, 0),
        { id: 'ar', type: 'arrow', x: 120, y: 30, width: 180, height: 0, points: [[0, 0], [180, 0]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' },
        box('i1', 'image', 0, 200),
        box('i2', 'image', 200, 200),
        box('f', 'frame', -10, -10),
        box('w', 'mystery', 0, 0),
        { id: 'bad', type: 'rectangle', x: 'no' },
      ]),
    );
    expect(l).toEqual(
      expect.arrayContaining([
        'Elemento ilegible omitido',
        'Imágenes omitidas (2 veces)',
        'Marcos (frames) omitidos: se pierde su agrupación',
        'Elemento de tipo "mystery" omitido',
      ]),
    );
  });

  it('keeps the turn of nodes, shapes and texts in degrees, and says when a free arrow loses it', () => {
    const { spec: s, losses: l } = flow(
      scene([
        box('a', 'rectangle', 0, 0, { angle: Math.PI / 6 }),
        box('b', 'diamond', 300, 0, { angle: -Math.PI / 2 }),
        { id: 'ar', type: 'arrow', x: 120, y: 30, width: 180, height: 0, angle: 1, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' },
        box('c', 'ellipse', 0, 300, { angle: Math.PI }),
        box('d', 'rectangle', 200, 300, { angle: 2 * Math.PI }),
        { id: 't', type: 'text', x: 10, y: 500, text: 'hola', angle: Math.PI / 4 },
      ]),
    );
    expect(s.nodes.map((n) => n.rotate)).toEqual([30, 270]);
    expect(s.shapes?.map((sh) => [sh.kind, sh.rotate])).toEqual([['ellipse', 180], ['rect', undefined], ['text', 45]]);
    expect(l).not.toContain('Rotación de una flecha libre no conservada');
    const free = flow(scene([box('a', 'rectangle', 0, 0), label('la', 'a', 'A'), { id: 'ar', type: 'arrow', x: 0, y: 200, width: 90, height: 0, angle: 1 }]));
    expect(free.losses).toContain('Rotación de una flecha libre no conservada');
  });

  it('makes ids unique, falls back to n1… for unlabeled nodes and reverses arrows that only point back', () => {
    const { spec: s } = flow(
      scene([
        box('a', 'rectangle', 0, 0),
        label('la', 'a', 'Paso'),
        box('b', 'rectangle', 200, 0),
        label('lb', 'b', 'paso'),
        box('c', 'rectangle', 400, 0),
        { id: 'x', type: 'arrow', x: 0, y: 0, width: 1, height: 1, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, startArrowhead: 'arrow', endArrowhead: null },
        { id: 'y', type: 'arrow', x: 0, y: 0, width: 1, height: 1, startBinding: { elementId: 'b' }, endBinding: { elementId: 'c' }, startArrowhead: null, endArrowhead: null },
      ]),
    );
    expect(s.nodes.map((n) => n.id)).toEqual(['paso', 'paso-2', 'n3']);
    expect(s.edges).toEqual([
      { from: 'paso-2', to: 'paso', kind: 'flow' },
      { from: 'paso-2', to: 'n3', kind: 'plain' },
    ]);
  });

  it('promotes labelled shapes to nodes when no arrow joins them', () => {
    const { spec: s, losses: l } = flow(
      scene([box('a', 'rectangle', 50, 50), label('la', 'a', 'Uno'), box('b', 'diamond', 250, 50), label('lb', 'b', 'Dos'), box('c', 'ellipse', 0, 300), label('t', null, 'suelto', 10, 10)]),
    );
    expect(s.nodes.map((n) => [n.id, n.kind])).toEqual([
      ['uno', 'action'],
      ['dos', 'decision'],
    ]);
    expect(s.edges).toEqual([]);
    expect(s.shapes?.map((sh) => [sh.id, sh.kind, sh.x, sh.y])).toEqual([
      ['s1', 'ellipse', 20, 310],
      ['s2', 'text', 30, 20],
    ]);
    expect(l[0]).toBe('Ninguna flecha une figuras: las figuras con texto se importan como nodos sueltos.');
  });

  it('fails with a clear message when there is nothing to import', () => {
    expect(() => importExcalidraw(scene([label('t', null, 'solo texto'), box('d', 'freedraw', 0, 0)]))).toThrow('El archivo Excalidraw no tiene figuras para importar.');
    expect(() => importExcalidraw(scene([box('a', 'rectangle', 0, 0, { isDeleted: true }), label('la', 'a', 'X')]))).toThrow('El archivo Excalidraw no tiene figuras para importar.');
    expect(() => importExcalidraw('{"type":"flow"}')).toThrow(/^Excalidraw: /);
    expect(() => importExcalidraw('no es json')).toThrow('Excalidraw: el archivo no es JSON válido.');
  });

  it('reads the clipboard form', () => {
    const { spec: s } = flow(scene([box('a', 'rectangle', 0, 0), label('la', 'a', 'A'), box('b', 'rectangle', 200, 0), label('lb', 'b', 'B'), { id: 'x', type: 'arrow', x: 120, y: 30, width: 80, height: 0, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' }], 'excalidraw/clipboard'));
    expect(s.edges).toEqual([{ from: 'a', to: 'b', kind: 'flow' }]);
  });

  it('is reachable through importDiagram, detectFormat and loadSource', () => {
    expect(detectFormat(FIXTURE)).toBe('excalidraw');
    expect(importDiagram(FIXTURE, 'excalidraw')).toEqual(importExcalidraw(FIXTURE));
    const loaded = loadSource(`﻿${FIXTURE}`, 'excalidraw');
    expect(loaded.errors).toEqual([]);
    expect(loaded.losses).toHaveLength(5);
    expect(parseDiagram(loaded.data).type).toBe('flow');
    expect(loadSource('{"type":"excalidraw","elements":[]}', 'excalidraw').errors[0]?.message).toBe('El archivo Excalidraw no tiene figuras para importar.');
  });
});

it('takes no word of the language for a kind of element', () => {
  expect(() => importExcalidraw(scene([box('a', 'constructor', 0, 0), box('b', 'rectangle', 200, 0), label('l', 'b', 'Box')]))).not.toThrow();
});

describe('Excalidraw fields without a place', () => {
  const arrow = (extra: object = {}): object => ({ id: 'x', type: 'arrow', x: 120, y: 30, width: 80, height: 0, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow', ...extra });
  const pair = (extra: Record<string, unknown> = {}): object[] => [box('a', 'rectangle', 0, 0, extra), box('b', 'rectangle', 200, 0)];
  const plain = flow(scene([...pair(), arrow()])).losses;
  const added = (elements: object[]): string[] => flow(scene(elements)).losses.filter((loss) => !plain.includes(loss));

  it('says each one: links, groups, bends and the names of the frames', () => {
    expect(added([...pair({ link: 'https://example.com' }), arrow()])).toEqual(['Enlaces de los elementos no conservados']);
    expect(added([...pair({ groupIds: ['g'] }), arrow()])).toEqual(['Grupos de las figuras convertidas en nodos no conservados']);
    expect(added([...pair(), arrow({ points: [[0, 0], [40, 40], [80, 0]] })])).toEqual([expect.stringMatching(/^Puntos intermedios de una conexión/)]);
    expect(added([...pair(), arrow(), box('f', 'rectangle', 0, 200, { groupIds: ['in', 'out'] })])).toEqual([expect.stringMatching(/^Grupos dentro de otros/)]);
    expect(added([...pair(), arrow(), box('f', 'frame', 0, 0, { name: 'Billing' }), box('g', 'frame', 0, 0, { name: 'Sales' }), box('h', 'frame', 0, 0, { name: null })])).toEqual([
      'Marcos (frames) omitidos: se pierde su agrupación (3 veces)',
      'Nombres de los marcos omitidos: "Billing", "Sales"',
    ]);
  });

  it('opens a drawing with more shapes than a call has arguments', () => {
    const many = Array.from({ length: 130_000 }, (_, i) => box(`r${i}`, 'rectangle', i - 5, i - 7));
    const { data } = importExcalidraw(scene([...pair(), arrow(), ...many]));
    expect((data as FlowSpec).positions).toEqual({ n1: { x: 25, y: 27 }, n2: { x: 225, y: 27 } });
  });
});
