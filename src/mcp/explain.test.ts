import { describe, expect, it } from 'vitest';
import { toJson, type JsonValue } from '../canvas-ops.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { explainElement, locate, scopeOf } from './explain.js';
import type { Data } from './result.js';

const FLOW = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar', kind: 'decision' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'json' }],
  lanes: [{ id: 'core', title: 'Core', nodes: ['a', 'b'] }],
  shapes: [{ id: 'flecha', kind: 'arrow', x: 10, y: 10, x2: 110, y2: 40 }],
  comments: [{ id: 'q', x: 0, y: 0, on: 'a', by: 'Ana', text: '¿Pull o push?' }],
};

const ARCH = {
  type: 'architecture',
  nodes: [{ id: 'user', title: 'Usuario', tech: 'user' }],
  zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'Core API', tech: 'gcp.cloudrun', source: 'src/api', lines: ['NestJS'] }, { id: 'db', tech: 'gcp.cloudsql' }] }],
  edges: [
    { from: 'user', to: 'api', label: 'HTTPS' },
    { from: 'api', to: 'db', label: 'SQL', kind: 'sync', evidence: ['src/api/db.ts:12'] },
  ],
};
const PAGES = { type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: FLOW }, { id: 'p2', name: 'Dos', file: 'x.oak' }] };

const copy = (v: unknown): JsonValue => toJson(v);

describe('scopeOf', () => {
  it('uses the root of a diagram and the only inline page of a pages document', () => {
    expect(scopeOf(copy(FLOW))).toMatchObject({ prefix: '', type: 'flow' });
    expect(scopeOf(copy(PAGES))).toMatchObject({ prefix: 'pages.0.diagram.', type: 'flow' });
  });

  it('names the pages when the page does not exist, and refuses what has no type', () => {
    expect(() => scopeOf(copy(PAGES), 'nada')).toThrow(/There is no page "nada".+p1/);
    expect(() => scopeOf(copy({ title: 'D' }))).toThrow(/has no type/);
  });
});

describe('locate', () => {
  it('finds nodes by id, connections by from->to and elements by path', () => {
    const scope = scopeOf(copy(ARCH));
    expect(locate(scope, 'api')).toMatchObject({ path: 'zones.0.nodes.0', ref: 'api', role: 'node', ancestors: ['zones.0'] });
    expect(locate(scope, 'api->db')).toMatchObject({ path: 'edges.1', ref: 'edges.1', role: 'edge' });
    expect(locate(scope, 'edges.0').element).toMatchObject({ from: 'user' });
    expect(() => locate(scope, 'db->api')).toThrow('There is no connection db -> api.');
    expect(() => locate(scope, 'nada')).toThrow('There is no element "nada".');
  });

  it('prefixes paths inside a pages document', () => {
    expect(locate(scopeOf(copy(PAGES)), 'a->b').path).toBe('pages.0.diagram.edges.0');
  });
});

describe('explainElement', () => {
  it('describes an architecture node: zone, tech, connections with evidence and code source', () => {
    const told = explainElement(scopeOf(copy(ARCH)), 'api');
    expect(told).toMatchObject({ id: 'api', kind: 'node', type: 'architecture', label: 'Core API', tech: 'gcp.cloudrun', path: 'zones.0.nodes.0', element: { lines: ['NestJS'] } });
    expect(told.container).toEqual([{ kind: 'zone', id: 'gcp', label: 'GCP' }]);
    expect(told.connections).toEqual({
      in: [{ from: 'user', to: 'api', label: 'HTTPS' }],
      out: [{ from: 'api', to: 'db', label: 'SQL', kind: 'sync', evidence: ['src/api/db.ts:12'] }],
    });
    expect(told.references).toEqual({ source: 'src/api' });
    expect(told).toMatchObject({ comments: [], actions: [] });
  });

  it('lists the lane, the comments on a flow node and explains a connection', () => {
    const scope = scopeOf(copy(FLOW));
    const node = explainElement(scope, 'a');
    expect(node.container).toEqual([{ kind: 'lane', id: 'core', label: 'Core' }]);
    expect(node.comments).toEqual([{ id: 'q', on: 'a', resolved: false, by: 'Ana', text: '¿Pull o push?', replies: [] }]);
    const edge = explainElement(scope, 'a->b');
    expect(edge).toMatchObject({ id: 'edges.0', kind: 'connection', connection: { from: 'a', to: 'b', label: 'json' } });
    expect(edge).not.toHaveProperty('connections');
  });

  it('tells the tasks before and after one, and the place that the file fixes', () => {
    const gantt = { type: 'gantt', sections: [{ tasks: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', after: 'a' }, { id: 'c', after: ['b'] }] }], positions: { b: { x: 1, y: 2 } } };
    expect(explainElement(scopeOf(copy(gantt)), 'b')).toMatchObject({ kind: 'task', dependsOn: [{ id: 'a', label: 'A' }], followedBy: [{ id: 'c' }], position: { x: 1, y: 2 } });
  });
});

describe('explainElement: who gives each value of the look', () => {
  const styled = (text: string): JsonValue => {
    const { data, errors } = parseOak(text);
    expect(errors).toEqual([]);
    return copy(data);
  };
  const LOOK = `color marca "#c33c00"
style node [shadow: soft, stroke: gray]
style .critico [fill: "#fde8e8", stroke: marca, weight: 2.5]
style .pago [color: marca, line: dashed]
`;
  const look = (told: Data): unknown => told.look;

  it('names the class, the base style or the element itself, with the final colours', () => {
    const scope = scopeOf(
      styled(`architecture right format 2
${LOOK}zone z "Z"
  api "API" [class: critico, stroke: teal, opacity: 0.5]
db "BD"
api -> db [class: pago, weight: 3]
shape nota rect "Nota" [class: critico] @ 10,10
`),
    );
    const api = explainElement(scope, 'api');
    expect(look(api)).toEqual([
      { key: 'shadow', value: 'soft', from: 'style node' },
      { key: 'stroke', value: '#0b4f59', from: 'own' },
      { key: 'fill', value: '#fde8e8', from: 'style .critico' },
      { key: 'weight', value: 2.5, from: 'style .critico' },
      { key: 'opacity', value: 0.5, from: 'own' },
    ]);
    expect(api).toMatchObject({ element: { class: 'critico' } });
    expect(look(explainElement(scope, 'db'))).toEqual([{ key: 'shadow', value: 'soft', from: 'style node' }, { key: 'stroke', value: '#576b6e', from: 'style node' }]);
    expect(look(explainElement(scope, 'api->db'))).toEqual([{ key: 'color', value: '#c33c00', from: 'style .pago' }, { key: 'line', value: 'dashed', from: 'style .pago' }, { key: 'weight', value: 3, from: 'own' }]);
    expect(look(explainElement(scope, 'nota'))).toEqual([{ key: 'weight', value: 2.5, from: 'style .critico' }]);
    expect(look(explainElement(scope, 'z'))).toBeUndefined();
  });

  it('uses the shared styles of a pages file, and those of the page over them', () => {
    const doc = styled(`pages "P" [format: 2]
${LOOK}page a "A"
  flow
  x [class: critico]
page b "B"
  flow
  style .critico [fill: teal]
  x [class: critico]
`);
    expect(look(explainElement(scopeOf(doc, 'a'), 'x'))).toContainEqual({ key: 'fill', value: '#fde8e8', from: 'style .critico' });
    expect(look(explainElement(scopeOf(doc, 'b'), 'x'))).toEqual([
      { key: 'shadow', value: 'soft', from: 'style node' },
      { key: 'stroke', value: '#576b6e', from: 'style node' },
      { key: 'fill', value: '#0b4f59', from: 'style .critico' },
    ]);
  });

  it('says nothing about it without a format', () => {
    const own = scopeOf(copy({ ...FLOW, nodes: [{ id: 'a', label: 'Recibir', fill: '#ffffff' }] }));
    expect(look(explainElement(own, 'a'))).toBeUndefined();
  });
});
