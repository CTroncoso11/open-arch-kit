import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type ArchZone, type DiagramSpec, DiagramSpecSchema, type MindNode, type StateNode } from 'oak-format/engine/types.js';
import { importDiagram } from './index.js';
import { exportMermaid as toMermaid } from './to-mermaid/index.js';

const SPECS = join(import.meta.dirname, 'fixtures', 'specs');

type Of<K extends DiagramSpec['type']> = Extract<DiagramSpec, { type: K }>;

function roundTrip(spec: DiagramSpec): DiagramSpec {
  const { text } = toMermaid(spec);
  const back = DiagramSpecSchema.safeParse(importDiagram(text, 'mermaid').data);
  if (!back.success) throw new Error(`${JSON.stringify(back.error.issues.slice(0, 3))}\n${text}`);
  return back.data;
}

function as<K extends DiagramSpec['type']>(spec: DiagramSpec, type: K): Of<K> {
  expect(spec.type).toBe(type);
  return spec as Of<K>;
}

const flowView = (s: Of<'flow'>) => ({
  title: s.title,
  nodes: s.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.label, sub: n.sub })).sort((a, b) => a.id.localeCompare(b.id)),
  edges: s.edges.map((e) => ({ from: e.from, to: e.to, kind: e.kind, label: e.label })),
  lanes: s.lanes ?? [],
});

function zoneRows(zones: ArchZone[], parent: string | undefined): { id: string; title: string; parent?: string; nodes: string[] }[] {
  return zones.flatMap((z) => [{ id: z.id, title: z.title, parent, nodes: z.nodes.map((n) => `${n.id}:${n.title}`) }, ...zoneRows(z.zones, z.id)]);
}

const archNodes = (s: Of<'architecture'>): string[] => s.nodes.map((n) => `${n.id}:${n.title}`);

function stateView(s: Of<'state'>) {
  const name = new Map<string, string>();
  const walk = (nodes: StateNode[], scope: string): unknown[] =>
    nodes.map((n) => {
      if (n.kind === 'start' || n.kind === 'end') {
        name.set(n.id, `[${n.kind}@${scope}]`);
        return name.get(n.id);
      }
      return { id: n.id, label: n.label, kind: n.kind, entry: n.entry, exit: n.exit, do: n.do, note: n.note, states: walk(n.states, n.id) };
    });
  const states = walk(s.states, '');
  const transitions = s.transitions.map((t) => ({ from: name.get(t.from) ?? t.from, to: name.get(t.to) ?? t.to, label: t.label }));
  return { states, transitions: transitions.sort((a, b) => `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`)) };
}

const mindView = (n: MindNode): unknown => ({ label: n.label, children: n.children.map(mindView) });

function load(name: string): DiagramSpec {
  return DiagramSpecSchema.parse(JSON.parse(readFileSync(join(SPECS, name), 'utf8')));
}

describe('round trip: spec → Mermaid → spec', () => {
  it('covers every fixture in fixtures/specs', () => {
    expect(readdirSync(SPECS).filter((f) => f.endsWith('.json')).length).toBeGreaterThanOrEqual(13);
  });

  it('flow', () => {
    const a = as(load('flow.json'), 'flow');
    const b = as(roundTrip(a), 'flow');
    expect(flowView(b)).toEqual(flowView(a));
    expect(b.direction).toBe(a.direction ?? 'down');
  });

  it('architecture without edge labels → architecture-beta', () => {
    const a = as(load('arch-plain.json'), 'architecture');
    expect(toMermaid(a).text).toContain('architecture-beta');
    const b = as(roundTrip(a), 'architecture');
    expect(b.title).toBe(a.title);
    expect(archNodes(b)).toEqual(archNodes(a));
    expect(zoneRows(b.zones, undefined)).toEqual(zoneRows(a.zones, undefined));
    expect(b.edges).toEqual(a.edges);
  });

  it('architecture with edge labels → flowchart with lanes', () => {
    const a = as(load('arch-labels.json'), 'architecture');
    const b = as(roundTrip(a), 'flow');
    const allNodes = [...a.nodes, ...zoneRows(a.zones, undefined).flatMap((z) => z.nodes.map((n) => ({ id: n.split(':')[0] ?? '' })))];
    expect(b.nodes.map((n) => n.id).sort()).toEqual(allNodes.map((n) => n.id).sort());
    expect(b.edges.map((e) => [e.from, e.to, e.label])).toEqual(a.edges.map((e) => [e.from, e.to, e.label]));
    for (const zone of zoneRows(a.zones, undefined)) {
      const lane = b.lanes?.find((l) => l.id === zone.id);
      if (zone.nodes.length === 0) continue;
      expect(lane?.title).toBe(zone.title);
      expect(lane?.nodes).toEqual(zone.nodes.map((n) => n.split(':')[0]));
    }
  });

  it('gantt', () => {
    const a = as(load('gantt.json'), 'gantt');
    const b = as(roundTrip(a), 'gantt');
    expect(b.title).toBe(a.title);
    expect(b.workdays).toBe(a.workdays);
    const view = (g: Of<'gantt'>) => g.sections.map((s) => ({ title: s.title, tasks: s.tasks.map(({ progress: _p, owner: _o, status, ...t }) => ({ ...t, status: status === 'prop' ? 'planned' : status })) }));
    expect(view(b)).toEqual(view(a));
  });

  it('gantt with lag: the task comes back on the same dates, with a fixed start', () => {
    const a = as(
      DiagramSpecSchema.parse({
        type: 'gantt',
        workdays: true,
        sections: [
          {
            title: 'S',
            collapsed: true,
            tasks: [
              { id: 'a', name: 'A', start: '2026-12-14', duration: '5d' },
              { id: 'b', name: 'B', after: 'a', lag: '2d', duration: '2d' },
            ],
          },
        ],
      }),
      'gantt',
    );
    const b = as(roundTrip(a), 'gantt');
    expect(b.sections[0]?.collapsed).toBe(false);
    expect(b.sections[0]?.tasks[1]).toMatchObject({ id: 'b', start: '2026-12-23', duration: '2d' });
    expect(b.sections[0]?.tasks[1]?.lag).toBeUndefined();
  });

  it('sequence', () => {
    const a = as(load('sequence.json'), 'sequence');
    const b = as(roundTrip(a), 'sequence');
    expect(b.title).toBe(a.title);
    expect(b.autonumber).toBe(a.autonumber);
    expect(b.participants.map((p) => [p.id, p.label, p.kind]).sort()).toEqual(a.participants.map((p) => [p.id, p.label, p.kind]).sort());
    expect(b.steps).toEqual(a.steps);
  });

  it('er', () => {
    const a = as(load('er.json'), 'er');
    const b = as(roundTrip(a), 'er');
    const view = (e: Of<'er'>) => ({
      entities: e.entities.map((x) => ({ id: x.id, label: x.label, columns: x.columns.map(({ nullable: _n, ...c }) => c) })),
      relations: e.relations.map(({ status: _s, ...r }) => r),
    });
    expect(view(b)).toEqual(view(a));
  });

  it('class', () => {
    const a = as(load('class.json'), 'class');
    const b = as(roundTrip(a), 'class');
    const view = (c: Of<'class'>) => ({
      classes: c.classes.map(({ status: _s, ...x }) => x).sort((p, q) => p.id.localeCompare(q.id)),
      relations: c.relations,
      namespaces: (c.namespaces ?? []).map((n) => ({ id: n.id, classes: n.classes })),
    });
    expect(view(b)).toEqual(view(a));
  });

  it('state', () => {
    const a = as(load('state.json'), 'state');
    const b = as(roundTrip(a), 'state');
    expect(stateView(b)).toEqual(stateView(a));
    expect(b.direction).toBe(a.direction);
  });

  it('mindmap', () => {
    const a = as(load('mindmap.json'), 'mindmap');
    const b = as(roundTrip(a), 'mindmap');
    expect(mindView(b.root)).toEqual(mindView(a.root));
  });

  it('gitgraph', () => {
    const a = as(load('gitgraph.json'), 'gitgraph');
    const b = as(roundTrip(a), 'gitgraph');
    expect(b.mainBranch).toBe(a.mainBranch);
    expect(b.actions).toEqual(a.actions);
  });

  for (const file of ['chart-pie.json', 'chart-bar.json', 'chart-line.json']) {
    it(`chart (${file})`, () => {
      const a = as(load(file), 'chart');
      const b = as(roundTrip(a), 'chart');
      const view = (c: Of<'chart'>) => ({ kind: c.kind, title: c.title, categories: c.categories, values: c.series.map((s) => s.values), unit: c.unit, yMin: c.yMin, yMax: c.yMax, showValues: c.showValues });
      expect(view(b)).toEqual(view(a));
    });
  }

  it('wireframe is not expressible', () => {
    const w = DiagramSpecSchema.parse({ type: 'wireframe', screens: [{ elements: [{ kind: 'button', text: 'OK' }] }] });
    const out = toMermaid(w);
    expect(out.text).toBe('');
    expect(out.losses[0]).toMatch(/wireframe/);
  });
});
