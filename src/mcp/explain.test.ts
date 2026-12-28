import { describe, expect, it } from 'vitest';
import { toJson, type JsonValue } from '../canvas-ops.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { explainElement, locate, scopeOf } from './explain.js';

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
    expect(() => scopeOf(copy(PAGES), 'nada')).toThrow(/No existe la página "nada".+p1/);
    expect(() => scopeOf(copy({ title: 'D' }))).toThrow(/no tiene type/);
  });
});

describe('locate', () => {
  it('finds nodes by id, connections by from->to and elements by path', () => {
    const scope = scopeOf(copy(ARCH));
    expect(locate(scope, 'api')).toMatchObject({ path: 'zones.0.nodes.0', ref: 'api', role: 'node', ancestors: ['zones.0'] });
    expect(locate(scope, 'api->db')).toMatchObject({ path: 'edges.1', ref: 'edges.1', role: 'edge' });
    expect(locate(scope, 'edges.0').element).toMatchObject({ from: 'user' });
    expect(() => locate(scope, 'db->api')).toThrow('No existe la conexión db -> api.');
    expect(() => locate(scope, 'nada')).toThrow('No existe el elemento "nada".');
  });

  it('prefixes paths inside a pages document', () => {
    expect(locate(scopeOf(copy(PAGES)), 'a->b').path).toBe('pages.0.diagram.edges.0');
  });
});

describe('explainElement', () => {
  it('describes an architecture node: zone, tech, connections with evidence and code source', () => {
    const text = explainElement(scopeOf(copy(ARCH)), 'api');
    expect(text).toContain('api · nodo de un diagrama architecture · "Core API"');
    expect(text).toContain('Datos: tech: gcp.cloudrun');
    expect(text).toContain('lines: NestJS');
    expect(text).toContain('Dentro de: zona gcp ("GCP")');
    expect(text).toContain('Entradas (1):\n- user → api : HTTPS');
    expect(text).toContain('Salidas (1):\n- api → db : SQL [sync] · evidencia: src/api/db.ts:12');
    expect(text).toContain('- source: src/api');
  });

  it('lists the lane, the comments on a flow node and explains a connection', () => {
    const scope = scopeOf(copy(FLOW));
    const node = explainElement(scope, 'a');
    expect(node).toContain('Dentro de: carril core ("Core")');
    expect(node).toContain('Comentarios sobre a (1):\n- q (sobre a): Ana: "¿Pull o push?"');
    expect(explainElement(scope, 'a->b')).toContain('Conexión: a → b : json');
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
  const line = (text: string): string | undefined => text.split('\n').find((l) => l.startsWith('Aspecto: '));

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
    expect(line(api)).toBe('Aspecto: shadow: soft (de style node) · stroke: #0b4f59 (propio) · fill: #fde8e8 (de .critico) · weight: 2.5 (de .critico) · opacity: 0.5 (propio)');
    expect(api).toContain('class: critico');
    expect(line(explainElement(scope, 'db'))).toBe('Aspecto: shadow: soft (de style node) · stroke: #576b6e (de style node)');
    expect(line(explainElement(scope, 'api->db'))).toBe('Aspecto: color: #c33c00 (de .pago) · line: dashed (de .pago) · weight: 3 (propio)');
    expect(line(explainElement(scope, 'nota'))).toBe('Aspecto: weight: 2.5 (de .critico)');
    expect(line(explainElement(scope, 'z'))).toBeUndefined();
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
    expect(line(explainElement(scopeOf(doc, 'a'), 'x'))).toContain('fill: #fde8e8 (de .critico)');
    expect(line(explainElement(scopeOf(doc, 'b'), 'x'))).toBe('Aspecto: shadow: soft (de style node) · stroke: #576b6e (de style node) · fill: #0b4f59 (de .critico)');
  });

  it('says nothing about it without a format', () => {
    const own = scopeOf(copy({ ...FLOW, nodes: [{ id: 'a', label: 'Recibir', fill: '#ffffff' }] }));
    expect(line(explainElement(own, 'a'))).toBeUndefined();
  });
});
