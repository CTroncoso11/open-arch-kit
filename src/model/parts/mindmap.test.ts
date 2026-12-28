import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { partKind, partRef, PARTS } from './index.js';
import { adopt, mindmap } from './mindmap.js';

const doc = (): JsonObject => ({
  type: 'mindmap',
  title: 'Mapa',
  root: {
    label: 'Centro',
    children: [{ label: 'A', children: [{ label: 'A1' }] }, { label: 'B' }],
  },
});

const labels = (d: JsonObject, path: string): string[] => objects(objectAt(d, path)?.children).map((c) => String(c.label));

describe('mindmap parts', () => {
  it('is registered and knows its roles', () => {
    expect(partKind(doc())).toBe('mindmap');
    expect(PARTS.mindmap).toBe(mindmap);
    expect(mindmap.role(doc(), '')).toBe('root');
    expect(mindmap.role(doc(), 'root')).toBe('center');
    expect(mindmap.role(doc(), 'root.children.0.children.0')).toBe('node');
    expect(mindmap.role(doc(), 'root.children.7')).toBeUndefined();
    expect(mindmap.name(doc(), 'root.children.1')).toBe('B');
  });

  it('adds a child to the selected idea, or to the centre', () => {
    const r = mindmap.add(doc(), 'node', ['root.children.1']);
    expect(r?.paths).toEqual(['root.children.1.children.0']);
    expect(getAt(r?.doc ?? {}, 'root.children.1.children.0.label')).toBe('Nueva idea');
    expect(mindmap.add(doc(), 'node', [])?.paths).toEqual(['root.children.2']);
  });

  it('Tab adds a child and Enter a sibling right after the selection', () => {
    const tab = mindmap.key?.(doc(), 'Tab', ['root.children.0']);
    expect(tab?.paths).toEqual(['root.children.0.children.1']);
    const enter = mindmap.key?.(doc(), 'Enter', ['root.children.0']);
    expect(enter?.paths).toEqual(['root.children.1']);
    expect(labels(enter?.doc ?? {}, 'root')).toEqual(['A', 'Nueva idea', 'B']);
    expect(mindmap.key?.(doc(), 'Enter', ['root'])?.paths).toEqual(['root.children.2']);
  });

  it('removes and duplicates ideas but never the centre', () => {
    expect(mindmap.remove(doc(), ['root'])).toEqual(doc());
    expect(labels(mindmap.remove(doc(), ['root.children.0', 'root.children.0.children.0']), 'root')).toEqual(['B']);
    const dup = mindmap.duplicate(doc(), ['root.children.0']);
    expect(dup?.paths).toEqual(['root.children.1']);
    expect(labels(dup?.doc ?? {}, 'root')).toEqual(['A', 'A', 'B']);
    expect(mindmap.duplicate(doc(), ['root'])).toBeUndefined();
  });

  it('re-parents a subtree, refusing its own descendants', () => {
    const r = adopt(doc(), 'root.children.0', 'root.children.1');
    expect(r?.paths).toEqual(['root.children.0.children.0']);
    expect(labels(r?.doc ?? {}, 'root')).toEqual(['B']);
    expect(labels(r?.doc ?? {}, 'root.children.0.children.0')).toEqual(['A1']);
    expect(adopt(doc(), 'root.children.0', 'root.children.0.children.0')).toBeUndefined();
    expect(adopt(doc(), 'root', 'root.children.1')).toBeUndefined();
    expect(adopt(doc(), 'root.children.0.children.0', 'root.children.0')).toBeUndefined();
  });

  it('round-trips an edit through the .oak codec', () => {
    const edited = mindmap.add(doc(), 'node', ['root.children.1'])?.doc ?? {};
    const text = toOak(edited);
    expect(text).toContain('Nueva idea');
    expect(parseOak(text).data).toEqual(edited);
  });
});

describe('partRef', () => {
  it('prefers the spec id and falls back to the path', () => {
    const seq: JsonObject = { type: 'sequence', participants: [{ id: 'api' }], steps: [{ from: 'api', to: 'api' }] };
    expect(partRef(seq, 'participants.0')).toBe('api');
    expect(partRef(seq, 'steps.0')).toBe('steps.0');
  });
});
