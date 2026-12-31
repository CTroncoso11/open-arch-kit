import { describe, expect, it } from 'vitest';
import { classDiagramsOfFiles } from '../discover/classes.js';
import { erDiagramOfFiles } from '../discover/er.js';
import { discoverFiles, type SourceFile } from '../discover/index.js';
import { isRecord } from '../discover/model.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import type { JsonObject } from '../sync/json-yjs.js';
import { GONE_MARK, RELATION_GONE_MARK, asJson, generatedSpec, merge } from './merge.js';
import type { ErInput, ClassInput } from '../convert/shared.js';

const repo: SourceFile[] = [
  { path: 'package.json', content: JSON.stringify({ name: 'shop', workspaces: ['apps/*'] }) },
  { path: 'apps/api/package.json', content: JSON.stringify({ name: 'api', dependencies: { express: '^4', pg: '^8' } }) },
  { path: 'apps/api/src/server.ts', content: "import express from 'express';\nimport { users } from './users/repo.js';\n" },
  { path: 'apps/api/src/users/repo.ts', content: "import { Pool } from 'pg';\n" },
  { path: 'apps/web/package.json', content: JSON.stringify({ name: 'web', dependencies: { react: '^18', api: '*' } }) },
  { path: 'apps/web/src/main.tsx', content: "import React from 'react';\nimport { client } from 'api';\n" },
];
const withoutWeb = repo.filter((f) => !f.path.startsWith('apps/web'));

interface NodeJson {
  id: string;
  title?: string;
  status?: string;
  lines?: string[];
  fill?: string;
}
const isNodeJson = (value: unknown): value is NodeJson => isRecord(value) && typeof value.id === 'string';
const nodesOf = (spec: JsonObject): NodeJson[] => {
  const zones = Array.isArray(spec.zones) ? spec.zones : [];
  const lists = [spec.nodes, ...zones.map((z) => (z !== null && typeof z === 'object' && !Array.isArray(z) ? z.nodes : undefined))];
  const out: NodeJson[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) if (isNodeJson(item)) out.push(item);
  }
  return out;
};
const node = (spec: JsonObject, id: string): NodeJson | undefined => nodesOf(spec).find((n) => n.id === id);

describe('merge (architecture)', () => {
  it('keeps positions, styles and titles, and marks boxes the code no longer has', async () => {
    const before = await discoverFiles(repo);
    const edited = generatedSpec({ kind: 'arch', discovery: before });
    const web = node(edited, 'apps-web');
    if (!web) throw new Error('sin nodo web');
    web.title = 'Tienda web';
    web.fill = '#ffeeaa';
    edited.positions = { 'apps-web': { x: 40, y: 80 }, 'apps-api-src': { x: 300, y: 80 } };
    edited.title = 'Mapa a mano';
    edited.lead = 'nota propia';

    const after = await discoverFiles(withoutWeb);
    const merged = merge(edited, { kind: 'arch', discovery: after });
    expect(merged.title).toBe('Mapa a mano');
    expect(merged.lead).toBe('nota propia');
    expect(merged.positions).toEqual(edited.positions);
    expect(node(merged, 'apps-web')).toMatchObject({ title: 'Tienda web', fill: '#ffeeaa', status: 'risk' });
    expect(node(merged, 'apps-web')?.lines).toContain(GONE_MARK);
    expect(() => parseDiagram(merged)).not.toThrow();

    const again = merge(merged, { kind: 'arch', discovery: after });
    expect(again).toEqual(merged);

    const back = merge(merged, { kind: 'arch', discovery: before });
    expect(node(back, 'apps-web')?.lines).not.toContain(GONE_MARK);
    expect(node(back, 'apps-web')?.status).toBeUndefined();
    expect(node(back, 'apps-web')).toMatchObject({ title: 'Tienda web', fill: '#ffeeaa' });
  });

  it('adds new parts and replaces an empty or foreign document', async () => {
    const small = await discoverFiles(withoutWeb);
    const full = await discoverFiles(repo);
    const merged = merge(generatedSpec({ kind: 'arch', discovery: small }), { kind: 'arch', discovery: full });
    expect(node(merged, 'apps-web')).toMatchObject({ title: 'web', tech: 'react' });
    expect(merge({}, { kind: 'arch', discovery: full })).toEqual(generatedSpec({ kind: 'arch', discovery: full }));
    expect(merge({ type: 'flow', nodes: [] }, { kind: 'arch', discovery: full }).type).toBe('architecture');
  });
});

const classesOf = async (files: SourceFile[]): Promise<ClassInput> => {
  const spec = (await classDiagramsOfFiles(files))[0]?.spec;
  if (!spec) throw new Error('sin clases');
  return spec;
};
const classItem = (spec: JsonObject, id: string): JsonObject | undefined =>
  (Array.isArray(spec.classes) ? spec.classes : []).find((c): c is JsonObject => c !== null && typeof c === 'object' && !Array.isArray(c) && c.id === id);

describe('merge (classes)', () => {
  const v1: SourceFile[] = [
    { path: 'a.ts', content: 'export class Order { lines: Line[] = []; total(): number { return 0; } }\nexport class Line {}\nexport class Old {}' },
  ];
  const v2: SourceFile[] = [
    { path: 'a.ts', content: 'export class Order { lines: Line[] = []; owner?: Customer; total(): number { return 0; } }\nexport class Line {}\nexport class Customer {}' },
  ];

  it('updates members from the code, keeps manual edits, adds new classes and marks removed ones', async () => {
    const current = asJson(await classesOf(v1));
    const order = classItem(current, 'Order');
    if (!order) throw new Error('sin Order');
    order.label = 'Pedido';
    order.status = 'prop';
    current.positions = { Order: { x: 10, y: 20 } };
    const relations = Array.isArray(current.relations) ? current.relations : [];
    const first = relations[0];
    if (first !== null && typeof first === 'object' && !Array.isArray(first)) first.label = 'contiene';

    const merged = merge(current, { kind: 'classes', spec: await classesOf(v2) });
    expect(classItem(merged, 'Order')).toEqual({ id: 'Order', label: 'Pedido', status: 'prop', attributes: ['+ lines: Line[]', '+ owner: Customer'], methods: ['+ total(): number'] });
    expect(classItem(merged, 'Customer')).toBeDefined();
    expect(classItem(merged, 'Old')).toMatchObject({ label: `Old (${GONE_MARK})`, status: 'risk' });
    expect(merged.positions).toEqual({ Order: { x: 10, y: 20 } });
    expect(merged.relations).toEqual([
      { from: 'Order', to: 'Line', kind: 'composition', fromCard: '1', toCard: '*', label: 'contiene' },
      { from: 'Order', to: 'Customer', kind: 'association' },
    ]);
    expect(() => parseDiagram(merged)).not.toThrow();

    const back = merge(merged, { kind: 'classes', spec: await classesOf(v1) });
    expect(classItem(back, 'Old')).toEqual({ id: 'Old', attributes: [], methods: [] });
    expect(classItem(back, 'Customer')).toMatchObject({ label: `Customer (${GONE_MARK})`, status: 'risk' });
  });
});

describe('merge (removed relations)', () => {
  const linked: SourceFile[] = [{ path: 'a.ts', content: 'export class Order { owner?: Customer; lines: Line[] = []; }\nexport class Customer {}\nexport class Line {}' }];
  const unlinked: SourceFile[] = [{ path: 'a.ts', content: 'export class Order { lines: Line[] = []; }\nexport class Customer {}\nexport class Line {}' }];
  const relationsOf = (spec: JsonObject): JsonObject[] =>
    (Array.isArray(spec.relations) ? spec.relations : []).filter((r): r is JsonObject => r !== null && typeof r === 'object' && !Array.isArray(r));
  const between = (spec: JsonObject, from: string, to: string): JsonObject | undefined => relationsOf(spec).find((r) => r.from === from && r.to === to);

  it('marks a relation the code lost between two classes it still has, and unmarks it when it comes back', async () => {
    const current = asJson(await classesOf(linked));
    const owner = between(current, 'Order', 'Customer');
    if (!owner) throw new Error('sin relación Order → Customer');
    owner.via = [{ x: 5, y: 5 }];

    const lost = merge(current, { kind: 'classes', spec: await classesOf(unlinked) });
    expect(between(lost, 'Order', 'Customer')).toEqual({ from: 'Order', to: 'Customer', kind: 'association', via: [{ x: 5, y: 5 }], label: RELATION_GONE_MARK });
    expect(between(lost, 'Order', 'Line')).toEqual(between(current, 'Order', 'Line'));
    expect(merge(lost, { kind: 'classes', spec: await classesOf(unlinked) })).toEqual(lost);
    expect(() => parseDiagram(lost)).not.toThrow();

    const back = merge(lost, { kind: 'classes', spec: await classesOf(linked) });
    expect(between(back, 'Order', 'Customer')).toEqual({ from: 'Order', to: 'Customer', kind: 'association', via: [{ x: 5, y: 5 }] });
  });

  it('keeps a hand-written label around the mark', async () => {
    const current = asJson(await classesOf(linked));
    const owner = between(current, 'Order', 'Customer');
    if (owner) owner.label = 'cliente';
    const lost = merge(current, { kind: 'classes', spec: await classesOf(unlinked) });
    expect(between(lost, 'Order', 'Customer')?.label).toBe(`cliente ${RELATION_GONE_MARK}`);
    const back = merge(lost, { kind: 'classes', spec: await classesOf(linked) });
    expect(between(back, 'Order', 'Customer')?.label).toBe('cliente');
  });

  it('leaves alone a relation to a class that is gone, which is marked itself', async () => {
    const current = asJson(await classesOf(linked));
    const merged = merge(current, { kind: 'classes', spec: await classesOf([{ path: 'a.ts', content: 'export class Order { lines: Line[] = []; }\nexport class Line {}' }]) });
    expect(between(merged, 'Order', 'Customer')).toEqual({ from: 'Order', to: 'Customer', kind: 'association' });
    expect(classItem(merged, 'Customer')).toMatchObject({ status: 'risk' });
  });
});

const erOf = async (sql: string): Promise<ErInput> => {
  const d = await erDiagramOfFiles([{ path: 'db.sql', content: sql }]);
  if (!d) throw new Error('sin modelo');
  return d.spec;
};
const entityOf = (spec: JsonObject, id: string): JsonObject | undefined =>
  (Array.isArray(spec.entities) ? spec.entities : []).find((e): e is JsonObject => e !== null && typeof e === 'object' && !Array.isArray(e) && e.id === id);

describe('merge (data model)', () => {
  const v1 = 'CREATE TABLE users (id int PRIMARY KEY, email text NOT NULL); CREATE TABLE orders (id int PRIMARY KEY, user_id int NOT NULL REFERENCES users (id)); CREATE TABLE coupons (code text PRIMARY KEY);';
  const v2 = 'CREATE TABLE users (id int PRIMARY KEY, email text NOT NULL, name text); CREATE TABLE orders (id int PRIMARY KEY, user_id int); CREATE TABLE refunds (id int PRIMARY KEY);';

  it('updates columns, keeps manual edits, adds new entities and marks removed entities and relations', async () => {
    const current = asJson(await erOf(v1));
    const users = entityOf(current, 'users');
    if (!users) throw new Error('sin users');
    users.label = 'Usuarios';
    current.positions = { users: { x: 1, y: 2 } };
    current.title = 'Datos a mano';

    const merged = merge(current, { kind: 'er', spec: await erOf(v2) });
    expect(merged.title).toBe('Datos a mano');
    expect(merged.positions).toEqual({ users: { x: 1, y: 2 } });
    expect(entityOf(merged, 'users')).toEqual({
      id: 'users',
      label: 'Usuarios',
      columns: [
        { name: 'id', type: 'int', key: 'pk' },
        { name: 'email', type: 'text' },
        { name: 'name', type: 'text', nullable: true },
      ],
    });
    expect(entityOf(merged, 'coupons')).toMatchObject({ label: `coupons (${GONE_MARK})`, status: 'risk' });
    expect(entityOf(merged, 'refunds')).toBeDefined();
    expect(merged.relations).toEqual([
      {
        from: 'users',
        to: 'orders',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['user_id'],
        label: RELATION_GONE_MARK,
        status: 'risk',
      },
    ]);
    expect(() => parseDiagram(merged)).not.toThrow();
    expect(merge(merged, { kind: 'er', spec: await erOf(v2) })).toEqual(merged);

    const back = merge(merged, { kind: 'er', spec: await erOf(v1) });
    expect(entityOf(back, 'coupons')).toEqual({ id: 'coupons', columns: [{ name: 'code', type: 'text', key: 'pk' }] });
    expect(back.relations).toEqual([
      {
        from: 'users',
        to: 'orders',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['user_id'],
      },
    ]);
  });

  it('keeps one relation per key and preserves a hand-written label', async () => {
    const twoKeys = (second: string): string =>
      `CREATE TABLE users (id int PRIMARY KEY); CREATE TABLE orders (id int PRIMARY KEY, buyer_id int REFERENCES users (id)${second});`;
    const relationsOf = (spec: JsonObject): JsonObject[] =>
      Array.isArray(spec.relations) ? spec.relations.filter((r): r is JsonObject => isRecord(r)) : [];
    const labelsOf = (spec: JsonObject): unknown[] => relationsOf(spec).map((r) => r.label);
    const current = asJson(await erOf(twoKeys(', seller_id int REFERENCES users (id)')));
    expect(labelsOf(current)).toEqual(['buyer_id', 'seller_id']);

    const changed = merge(current, { kind: 'er', spec: await erOf(twoKeys(', vendor_id int REFERENCES users (id)')) });
    expect(labelsOf(changed)).toEqual(['buyer_id', `seller_id ${RELATION_GONE_MARK}`, 'vendor_id']);
    expect(relationsOf(changed)[1]?.status).toBe('risk');

    const removed = merge(current, { kind: 'er', spec: await erOf(twoKeys(', seller_id int')) });
    expect(labelsOf(removed)).toEqual(['buyer_id', `seller_id ${RELATION_GONE_MARK}`]);
    expect(labelsOf(merge(removed, { kind: 'er', spec: await erOf(twoKeys(', seller_id int REFERENCES users (id)')) }))).toEqual([
      'buyer_id',
      'seller_id',
    ]);

    const gone = merge(current, { kind: 'er', spec: await erOf(twoKeys('').replace(' REFERENCES users (id)', '')) });
    expect(labelsOf(gone)).toEqual([`buyer_id ${RELATION_GONE_MARK}`, `seller_id ${RELATION_GONE_MARK}`]);
    expect(labelsOf(merge(gone, { kind: 'er', spec: await erOf(twoKeys(', vendor_id int REFERENCES users (id)')) }))).toEqual([
      'buyer_id',
      `seller_id ${RELATION_GONE_MARK}`,
      'vendor_id',
    ]);

    const relation = relationsOf(current)[0];
    if (relation) relation.label = 'compras';
    expect(labelsOf(merge(current, { kind: 'er', spec: await erOf(twoKeys(', vendor_id int REFERENCES users (id)')) }))).toEqual([
      'compras',
      `seller_id ${RELATION_GONE_MARK}`,
      'vendor_id',
    ]);
  });

  it('takes the ends of a kept relation from the code', async () => {
    const current = asJson(await erOf(v1));
    const merged = merge(current, { kind: 'er', spec: await erOf(v1.replace('user_id int NOT NULL', 'user_id int UNIQUE')) });
    expect(merged.relations).toEqual([
      {
        from: 'users',
        to: 'orders',
        fromCard: 'zero-one',
        toCard: 'zero-one',
        fromColumns: ['id'],
        toColumns: ['user_id'],
      },
    ]);
    expect(merge({ type: 'class', classes: [] }, { kind: 'er', spec: await erOf(v1) }).type).toBe('er');
  });
});

describe('merge after a reading that was cut short', () => {
  it('keeps the parts, links and technologies the reading did not reach', async () => {
    const full = generatedSpec({ kind: 'arch', discovery: await discoverFiles(repo) });
    const cut = { ...(await discoverFiles(withoutWeb)), truncated: true };
    const merged = merge(full, { kind: 'arch', discovery: cut });
    expect(nodesOf(merged).map((n) => n.id).sort()).toEqual(nodesOf(full).map((n) => n.id).sort());
    expect(nodesOf(merged).filter((n) => n.status === 'risk')).toEqual([]);
    expect(merged.edges).toHaveLength(Array.isArray(full.edges) ? full.edges.length : 0);
  });

  it('keeps members, columns and relations', () => {
    const classes = asJson({ type: 'class', classes: [{ id: 'A', attributes: ['x: int', 'y: int'] }, { id: 'B' }], relations: [{ from: 'A', to: 'B', kind: 'inheritance' }] });
    const cutClasses: ClassInput = { type: 'class', classes: [{ id: 'A', attributes: ['x: int', 'z: int'] }, { id: 'B' }], relations: [] };
    const merged = merge(classes, { kind: 'classes', spec: cutClasses, cut: true });
    expect(merged).toMatchObject({ classes: [{ id: 'A', attributes: ['x: int', 'z: int', 'y: int'] }, { id: 'B' }], relations: [{ from: 'A', to: 'B', kind: 'inheritance' }] });

    const er = asJson({
      type: 'er',
      entities: [{ id: 'a', columns: [{ name: 'id', key: 'pk' }, { name: 'b_id' }] }, { id: 'b', columns: [{ name: 'id' }] }],
      relations: [{ from: 'b', to: 'a', fromCard: 'one', toCard: 'many' }],
    });
    const cutEr: ErInput = { type: 'er', entities: [{ id: 'a', columns: [{ name: 'id', key: 'pk' }] }, { id: 'b', columns: [{ name: 'id' }] }], relations: [] };
    expect(merge(er, { kind: 'er', spec: cutEr, cut: true })).toEqual(er);
  });
});
