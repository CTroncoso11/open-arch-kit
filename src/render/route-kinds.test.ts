import { describe, expect, it } from 'vitest';
import { runCommand } from '../commands/run.js';
import type { CommandCtx } from '../commands/types.js';
import { getAt, type JsonObject } from '../model/index.js';
import { ClassSpecSchema } from 'oak-format/engine/specs/class.js';
import { ShapeSchema } from 'oak-format/engine/specs/common.js';
import { ErSpecSchema } from 'oak-format/engine/specs/er.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { routeMeta } from 'oak-format/engine/render/test-helpers.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-21T10:00:00.000Z', author: { name: 'Agente', agent: true } };

function changed(result: ReturnType<typeof runCommand>): JsonObject {
  if (result.refused !== undefined) throw new Error(result.refused);
  if (!result.doc) throw new Error(`sin cambios: ${result.summary}`);
  return result.doc;
}

const run = (doc: JsonObject, name: string, args: unknown): ReturnType<typeof runCommand> => runCommand(doc, { name, args }, CTX);

const ROUTES = ['ortho', 'curved', 'straight'] as const;

const CLASS_WITH_ROUTE = (route?: (typeof ROUTES)[number]): JsonObject => ({
  type: 'class',
  classes: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
  relations: [{ from: 'A', to: 'B', label: 'usa', ...(route === undefined ? {} : { route }) }],
  positions: { A: { x: 40, y: 40 }, B: { x: 480, y: 300 } },
});

const ER_WITH_ROUTE = (route?: (typeof ROUTES)[number]): JsonObject => ({
  type: 'er',
  entities: [{ id: 'a', columns: [] }, { id: 'b', columns: [] }],
  relations: [{ from: 'a', to: 'b', ...(route === undefined ? {} : { route }) }],
  positions: { a: { x: 40, y: 40 }, b: { x: 520, y: 300 } },
});

const ARROW_WITH_ROUTE = (route?: (typeof ROUTES)[number]): JsonObject => ({
  type: 'flow',
  nodes: [{ id: 'n', label: 'N' }],
  edges: [],
  shapes: [{ id: 'f', kind: 'arrow', x: 10, y: 10, x2: 150, y2: 70, end: 'arrow', ...(route === undefined ? {} : { route }) }],
});

const classPath = (svg: string): string => /<path class="cls-line[^"]*" d="([^"]+)"/.exec(svg)?.[1] ?? '';
const erPath = (svg: string): string => /<path class="er-line[^"]*" d="([^"]+)"/.exec(svg)?.[1] ?? '';
const arrowPath = (svg: string): string => /<path class="sh-body" d="([^"]+)"/.exec(svg)?.[1] ?? '';

const isAxisAligned = (d: string): boolean => {
  const commands = [...d.matchAll(/([MLHVQCZ])([^MLHVQCZ]*)/g)];
  if (commands.some(([, cmd]) => cmd !== 'M' && cmd !== 'L')) return false;
  let previous = { x: 0, y: 0 };
  for (const [, cmd, raw] of commands) {
    const coords = (raw ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
    if (cmd === 'M' || cmd === 'L') {
      if (coords.length !== 2 || coords.some((n) => !Number.isFinite(n))) return false;
      const point = { x: coords[0] as number, y: coords[1] as number };
      if (cmd === 'L' && point.x !== previous.x && point.y !== previous.y) return false;
      previous = point;
    }
  }
  return true;
};

const singleSegment = (d: string): boolean => /^M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+$/.test(d);
const hasCurve = (d: string): boolean => /[CQ]/.test(d);

describe('route schema', () => {
  it('accepts route on class relations, ER relations and free arrows', () => {
    expect(ClassSpecSchema.parse({ type: 'class', classes: [{ id: 'A' }, { id: 'B' }], relations: [{ from: 'A', to: 'B', route: 'curved' }] }).relations[0]?.route).toBe('curved');
    expect(ErSpecSchema.parse({ type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b', route: 'straight' }] }).relations[0]?.route).toBe('straight');
    expect(ShapeSchema.parse({ id: 'f', kind: 'arrow', x: 0, y: 0, x2: 80, y2: 40, route: 'ortho' }).route).toBe('ortho');
  });

  it('rejects route on non-arrow free shapes', () => {
    expect(ShapeSchema.safeParse({ id: 'r', kind: 'rect', x: 0, y: 0, route: 'curved' }).success).toBe(false);
  });
});

describe('style command route', () => {
  it('sets and clears route on class relations, ER relations and free arrows', () => {
    const cls = changed(run(CLASS_WITH_ROUTE(), 'style', { ids: ['relations.0'], route: 'curved' }));
    expect(getAt(cls, 'relations.0.route')).toBe('curved');
    expect(getAt(changed(run(cls, 'style', { ids: ['relations.0'], route: null })), 'relations.0')).not.toHaveProperty('route');

    const er = changed(run(ER_WITH_ROUTE(), 'style', { ids: ['a->b'], route: 'straight' }));
    expect(getAt(er, 'relations.0.route')).toBe('straight');
    expect(getAt(changed(run(er, 'style', { ids: ['relations.0'], route: null })), 'relations.0')).not.toHaveProperty('route');

    const arrow = changed(run(ARROW_WITH_ROUTE(), 'style', { ids: ['f'], route: 'ortho' }));
    expect(getAt(arrow, 'shapes.0.route')).toBe('ortho');
    expect(getAt(changed(run(arrow, 'style', { ids: ['f'], route: null })), 'shapes.0')).not.toHaveProperty('route');
  });

  it('styles a free connector created from the catalog', () => {
    const withConnector = changed(run({ type: 'flow', nodes: [], edges: [] }, 'add_node', { id: 'rel', shape: 'conn-er-1-n', x: 10, y: 20 }));
    expect(getAt(withConnector, 'shapes.0')).toMatchObject({ kind: 'arrow', start: 'cf-one', end: 'cf-many' });
    const styled = changed(run(withConnector, 'style', { ids: ['rel'], route: 'curved' }));
    expect(getAt(styled, 'shapes.0.route')).toBe('curved');
  });

  it('refuses route on non-arrow free shapes', () => {
    const doc: JsonObject = { type: 'flow', nodes: [], edges: [], shapes: [{ id: 'r', kind: 'rect', x: 0, y: 0 }] };
    expect(run(doc, 'style', { ids: ['r'], route: 'curved' }).refused).toMatch(/route no aplica a r/);
  });
});

describe('rendered routes for classes, ER and free arrows', () => {
  const render = async (doc: JsonObject): Promise<{ svg: string; path: string }> => {
    const spec = parseDiagram(doc);
    const out = await renderDiagram(spec, { editor: true });
    const path = spec.type === 'class' ? classPath(out.svg) : spec.type === 'er' ? erPath(out.svg) : arrowPath(out.svg);
    return { svg: out.svg, path };
  };

  for (const [name, make, kind] of [
    ['class relation', CLASS_WITH_ROUTE, 'class'],
    ['ER relation', ER_WITH_ROUTE, 'er'],
    ['free arrow', ARROW_WITH_ROUTE, 'shape'],
  ] as const) {
    it(`draws ${name} ortho, curved and straight with distinct paths`, async () => {
      const paths: Record<string, string> = {};
      for (const route of ROUTES) {
        const { path } = await render(make(route));
        expect(path, `${name} ${route}`).not.toBe('');
        paths[route] = path;
      }
      expect(hasCurve(paths.curved as string)).toBe(true);
      expect(isAxisAligned(paths.ortho as string)).toBe(true);
      expect(singleSegment(paths.straight as string)).toBe(true);
      expect(new Set(Object.values(paths)).size).toBe(3);
      if (kind === 'class' || kind === 'er') {
        const { svg } = await render(make('curved'));
        expect(routeMeta(svg)?.edges[0]?.route).toBe('curved');
      }
    });
  }

  it('keeps class and ER renders without route unchanged', async () => {
    const cls = await render(CLASS_WITH_ROUTE());
    expect(cls.path).toBe('M224 68L346 68Q352 68 352 74L352 322Q352 328 358 328L480 328');
    expect(routeMeta(cls.svg)?.edges[0]?.route).toBeUndefined();
    const er = await render(ER_WITH_ROUTE());
    expect(er.path).toBe('M210 62L359 62Q365 62 365 68L365 316Q365 322 371 322L520 322');
    expect(routeMeta(er.svg)?.edges[0]?.route).toBeUndefined();
  });

  it('keeps free arrows without route as a straight segment', async () => {
    const { path } = await render(ARROW_WITH_ROUTE());
    expect(path).toBe('M10 10L150 70');
    const straight = await render(ARROW_WITH_ROUTE('straight'));
    expect(straight.path).toBe(path);
  });
});
