import { describe, expect, it } from 'vitest';
import { diffDocs, diffSummary, isChanged, isDiffable, MOVE_THRESHOLD, type DiffBoxes, type DiffItem, type DocDiff } from './diff.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { speakIn } from '../i18n/request-lang.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';

const diffOf = (before: JsonObject, after: JsonObject, boxes?: DiffBoxes): DocDiff => diffDocs(resolveLook(before), resolveLook(after), boxes);
const brief = (items: DiffItem[]): string[] => items.map((i) => `${i.status} ${i.key}${i.aspects.length ? ` [${i.aspects.join(',')}]` : ''}`).sort();

describe('diffDocs', () => {
  const before: JsonObject = {
    type: 'flow',
    lanes: [{ id: 'l1', label: 'Caja', nodes: ['a', 'b'] }],
    nodes: [
      { id: 'a', label: 'Inicio', kind: 'start' },
      { id: 'b', label: 'Cobrar' },
      { id: 'c', label: 'Fin', kind: 'end' },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c', label: 'ok' },
    ],
  };

  it('finds added, removed and changed nodes, lanes and edges', () => {
    const after: JsonObject = {
      type: 'flow',
      lanes: [{ id: 'l1', label: 'Caja rápida', nodes: ['a'] }],
      nodes: [
        { id: 'a', label: 'Inicio', kind: 'end' },
        { id: 'b', label: 'Cobrar' },
        { id: 'd', label: 'Nuevo' },
      ],
      edges: [
        { from: 'a', to: 'b', label: 'sí' },
        { from: 'b', to: 'd' },
      ],
    };
    const diff = diffOf(before, after);
    expect(brief(diff.items)).toEqual(
      [
        'changed node:a [tipo]',
        'changed node:b [grupo]',
        'added node:d',
        'removed node:c',
        'changed zone:l1 [texto]',
        'changed edge:a>b:#0 [texto]',
        'added edge:b>d:#0',
        'removed edge:b>c:#0',
      ].sort(),
    );
    expect([diff.added, diff.removed, diff.changed]).toEqual([2, 2, 4]);
    expect(diff.items.find((i) => i.key === 'node:d')?.label).toBe('Nuevo');
    expect(diff.items.find((i) => i.key === 'edge:b>c:#0')).toMatchObject({ before: 1, after: undefined, label: 'b → c (ok)' });
    expect(diff.items.find((i) => i.key === 'edge:a>b:#0')).toMatchObject({ before: 0, after: 0 });
  });

  it('reports no differences for the same diagram, whatever the key order', () => {
    const reordered: JsonObject = { ...before, nodes: [{ kind: 'start', label: 'Inicio', id: 'a' }, { id: 'b', label: 'Cobrar' }, { id: 'c', label: 'Fin', kind: 'end' }] };
    expect(diffOf(before, before).items).toEqual([]);
    expect(diffOf(before, reordered).items).toEqual([]);
  });

  it('matches edges by ends and kind, pairing parallel edges in order', () => {
    const v: JsonObject = { type: 'class', classes: [{ id: 'A' }, { id: 'B' }], relations: [{ from: 'A', to: 'B', kind: 'association' }, { from: 'A', to: 'B', kind: 'association' }] };
    const now: JsonObject = { ...v, relations: [{ from: 'A', to: 'B', kind: 'composition' }, { from: 'A', to: 'B', kind: 'association' }] };
    expect(brief(diffOf(v, now).items)).toEqual(['added edge:A>B:composition#0', 'removed edge:A>B:association#1']);
  });

  it('counts a move only beyond the threshold and only when the element is pinned on a side', () => {
    const v: JsonObject = { type: 'architecture', nodes: [{ id: 'n' }, { id: 'm' }], positions: { n: { x: 0, y: 0 } } };
    const near: JsonObject = { ...v, positions: { n: { x: MOVE_THRESHOLD - 1, y: 0 } } };
    const far: JsonObject = { ...v, positions: { n: { x: MOVE_THRESHOLD + 1, y: 0 } } };
    expect(diffOf(v, near).items).toEqual([]);
    expect(brief(diffOf(v, far).items)).toEqual(['changed node:n [posición]']);
    const autoBoxes = { before: { m: { x: 0, y: 0, w: 10, h: 10 } }, after: { m: { x: 200, y: 0, w: 10, h: 10 } } };
    expect(diffOf(v, v, autoBoxes).items).toEqual([]);
    const dragged: JsonObject = { ...v, positions: { n: { x: 0, y: 0 }, m: { x: 300, y: 0 } } };
    expect(brief(diffOf(v, dragged, autoBoxes).items)).toEqual(['changed node:m [posición]']);
  });

  it('diffs nested zones, composite states and class namespaces without counting their children as changes', () => {
    const arch: JsonObject = { type: 'architecture', zones: [{ id: 'z', title: 'GCP', nodes: [{ id: 'n', title: 'API' }], zones: [{ id: 'in', title: 'VPC', nodes: [] }] }], nodes: [] };
    const archNow: JsonObject = { type: 'architecture', zones: [{ id: 'z', title: 'GCP', nodes: [{ id: 'n', title: 'API v2' }, { id: 'k' }], zones: [] }], nodes: [] };
    expect(brief(diffOf(arch, archNow).items)).toEqual(['added node:k', 'changed node:n [texto]', 'removed zone:in']);

    const state: JsonObject = { type: 'state', states: [{ id: 'c', label: 'Pago', states: [{ id: 's', label: 'Esperando' }] }], transitions: [] };
    const stateNow: JsonObject = { type: 'state', states: [{ id: 'c', label: 'Cobro', states: [{ id: 's', label: 'Esperando', note: 'máx 5 min' }] }], transitions: [] };
    expect(brief(diffOf(state, stateNow).items)).toEqual(['changed node:s [texto]', 'changed zone:c [texto]']);

    const cls: JsonObject = { type: 'class', namespaces: [{ id: 'ns', label: 'Dominio', classes: ['A'] }], classes: [{ id: 'A', attributes: ['x'] }, { id: 'B' }], relations: [] };
    const clsNow: JsonObject = { ...cls, namespaces: [{ id: 'ns', label: 'Dominio', classes: ['A', 'B'] }], classes: [{ id: 'A', attributes: ['x', 'y'] }, { id: 'B' }] };
    expect(brief(diffOf(cls, clsNow).items)).toEqual(['changed node:A [detalles]', 'changed node:B [grupo]']);
  });

  it('diffs ER entities and relations', () => {
    const er: JsonObject = { type: 'er', entities: [{ id: 'u', label: 'Usuario', columns: [] }], relations: [] };
    const erNow: JsonObject = { type: 'er', entities: [{ id: 'u', label: 'Usuario', columns: [], color: 'red' }, { id: 'p' }], relations: [{ from: 'u', to: 'p' }] };
    expect(brief(diffOf(er, erNow).items)).toEqual(['added edge:u>p:#0', 'added node:p', 'changed node:u [estilo]']);
  });

  it('draws nothing for documents that are not graph diagrams or changed kind', () => {
    const seq: JsonObject = { type: 'sequence', steps: [] };
    expect(isDiffable(seq)).toBe(false);
    expect(isDiffable({ type: 'er' })).toBe(true);
    expect(diffOf(seq, seq).items).toEqual([]);
    expect(diffOf({ type: 'flow', nodes: [{ id: 'a' }] }, { type: 'er', entities: [] }).items).toEqual([]);
  });
});

describe('a diff of resolved documents', () => {
  const styles: JsonObject = { '.critico': { order: 1, stroke: '#c33c00', weight: 3 }, edge: { order: 2, route: 'curved' } };
  const doc = (look: JsonObject = styles): JsonObject => ({
    type: 'flow',
    format: 2,
    styles: look,
    nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B', class: 'critico' }, { id: 'c', label: 'C' }],
    edges: [{ from: 'a', to: 'b' }],
  });
  const between = (before: JsonObject, after: JsonObject): string[] => brief(diffOf(before, after).items);

  it('marks each box and connection that uses a style that changed', () => {
    expect(between(doc(), doc())).toEqual([]);
    expect(between(doc(), doc({ ...styles, '.critico': { order: 1, stroke: '#0a7', weight: 5 } }))).toEqual(['changed node:a [estilo]', 'changed node:b [estilo]']);
    expect(between(doc(), doc({ ...styles, edge: { order: 2, route: 'straight' } }))).toEqual(['changed edge:a>b:#0 [estilo]']);
  });

  it('marks them too when the style is deleted, and not when only the way to write the look changes', () => {
    expect(between(doc(), doc({ edge: { order: 2, route: 'curved' } }))).toEqual(['changed node:a [estilo]', 'changed node:b [estilo]']);
    const own: JsonObject = { ...doc(), nodes: [{ id: 'a', label: 'A', stroke: '#c33c00', weight: 3 }, { id: 'b', label: 'B', class: 'critico' }, { id: 'c', label: 'C' }] };
    expect(between(doc(), own)).toEqual([]);
  });

  it('says "estilo" for each property of a look', () => {
    const edge = (look: JsonObject): JsonObject => ({ type: 'flow', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'a', ...look }] });
    const looks: JsonObject[] = [{ line: 'dashed' }, { weight: 4 }, { opacity: 0.5 }, { route: 'curved' }, { start: 'dot' }, { end: 'none' }, { travel: 'both' }];
    for (const look of looks) expect(between(edge({}), edge(look))).toEqual(['changed edge:a>a:#0 [estilo]']);
  });
});

describe('the free shapes', () => {
  const flow = (...shapes: JsonObject[]): JsonObject => ({ type: 'flow', nodes: [{ id: 'a' }], edges: [], shapes });
  const box: JsonObject = { id: 's1', kind: 'rect', x: 10, y: 0, width: 50, height: 50, label: 'Foto' };

  it('are compared as the other pieces', () => {
    const diff = diffOf(flow(box, { ...box, id: 's2' }), flow({ ...box, label: 'Mapa' }, { id: 's3', kind: 'ellipse', x: 0, y: 0 }));
    expect(brief(diff.items)).toEqual(['added shape:s3', 'changed shape:s1 [texto]', 'removed shape:s2']);
    expect(diff).toMatchObject({ added: 1, removed: 1, changed: 1 });
    expect(diff.items.map(({ label }) => label)).toEqual(['Mapa', 'Elipse', 'Foto']);
  });

  it('move when they go far enough, also only one end of an arrow', () => {
    const arrow: JsonObject = { id: 'f', kind: 'arrow', x: 0, y: 0, x2: 100, y2: 0 };
    expect(diffOf(flow(box), flow({ ...box, x: 10 + MOVE_THRESHOLD })).items).toEqual([]);
    expect(brief(diffOf(flow(box, arrow), flow({ ...box, x: 100 }, { ...arrow, y2: 90 })).items)).toEqual(['changed shape:f [posición]', 'changed shape:s1 [posición]']);
  });
});

describe('diffSummary', () => {
  it('says how many elements were added, removed and changed', () => {
    expect(diffSummary({ items: [], added: 3, removed: 1, changed: 2 })).toBe('3 agregados · 1 borrado · 2 cambiados');
    expect(diffSummary({ items: [], added: 1, removed: 0, changed: 0 })).toBe('1 agregado');
    expect(diffSummary({ items: [], added: 0, removed: 0, changed: 0 })).toBe('Sin diferencias');
  });
});

describe('what changed of the movement', () => {
  const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['a', 'b'] };
  const steps: JsonObject[] = [{ ids: ['a'], label: 'Entra' }, { label: 'Paga', actions: [SEND] }, { ids: ['b'], label: 'Llega' }];
  const FILE: JsonObject = {
    type: 'flow',
    format: 2,
    colors: { marca: '#c33c00' },
    motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, shadowColor: 'marca' }] }, giro: { durationMs: 600, frames: [{ at: 0, rotate: 5 }] } },
    packets: { pedido: { label: 'Pedido' } },
    icons: { caja: '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>' },
    nodes: [{ id: 'a', icon: 'own:caja' }, { id: 'b', motion: 'latido' }],
    edges: [{ from: 'a', to: 'b' }],
    animate: { steps },
  };
  const withSteps = (...list: JsonObject[]): JsonObject => ({ ...FILE, animate: { steps: list } });
  const says = (after: JsonObject, before = FILE): string => diffSummary(diffOf(before, after));
  const [one, two, three] = steps as [JsonObject, JsonObject, JsonObject];

  it('says nothing when nothing changed', () => {
    const diff = diffOf(FILE, structuredClone(FILE));
    expect(diff).toEqual({ items: [], added: 0, removed: 0, changed: 0 });
    expect(isChanged(diff)).toBe(false);
  });

  it.each<[string, JsonObject, string]>([
    ['a step more', withSteps(one, two, { ids: ['a'], label: 'Vuelve' }, three), 'animación: 1 paso nuevo'],
    ['steps less', withSteps(two), 'animación: 2 pasos se van'],
    ['a deep change of an action', withSteps(one, { label: 'Paga', actions: [{ ...SEND, then: [{ do: 'hide', on: ['b'] }] }] }, three), 'animación: 1 paso cambia'],
    ['a step in another place', withSteps(three, one, two), 'animación: 1 paso cambia'],
    ['how it plays', { ...FILE, animate: { steps, stepMs: 500 } }, 'animación: se reproduce de otra manera'],
    ['the automatic order', { ...FILE, animate: {} }, 'animación: 3 pasos se van, se reproduce de otra manera'],
    ['an animation and a packet', { ...FILE, motions: { giro: { durationMs: 700, frames: [{ at: 0, rotate: 5 }] }, latido: (FILE.motions as JsonObject).latido ?? {} }, packets: { pedido: { label: 'Pedido' }, caja: { size: 20 } } }, 'animación: 1 movimiento cambia, 1 paquete de datos nuevo'],
    ['a colour that an animation uses', { ...FILE, colors: { marca: '#00aa77' } }, 'animación: 1 movimiento cambia'],
  ])('says %s in one line, without marking any piece', (_name, after, line) => {
    const diff = diffOf(FILE, after);
    expect(diff.items).toEqual([]);
    expect(isChanged(diff)).toBe(true);
    expect(diffSummary(diff)).toBe(line);
  });

  it('marks the boxes of an own icon that is drawn in another way', () => {
    const diff = diffOf(FILE, { ...FILE, icons: { caja: '<svg viewBox="0 0 8 8"><path d="M0 0h4v4z"/></svg>' } });
    expect(brief(diff.items)).toEqual(['changed node:a [estilo]']);
    expect(diffSummary(diff)).toBe('1 cambiado · animación: 1 ícono propio cambia');
  });

  it('goes after the pieces, also in English', () => {
    const after: JsonObject = { ...withSteps(one, two), nodes: [{ id: 'a', icon: 'own:caja', label: 'App' }, { id: 'b', motion: 'latido' }] };
    expect(says(after)).toBe('1 cambiado · animación: 1 paso se va');
    expect(speakIn('en', () => says(after))).toBe('1 changed · animation: 1 step goes away');
  });

  it('is also said of a diagram that is not a graph', () => {
    const before: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b' }], animate: { steps: [one] } };
    expect(says({ ...before, animate: { steps: [one, three] } }, before)).toBe('animación: 1 paso nuevo');
  });
});
