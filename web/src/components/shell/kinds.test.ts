import { describe, expect, it } from 'vitest';
import { DIAGRAM_TYPES } from '../../api/schemas';
import { describeMeta, isVisualKind, KIND_LABEL } from './kinds';

const meta = (kind: (typeof DIAGRAM_TYPES)[number], nodes: number, edges: number) => ({ kind, nodes, edges, width: 640, height: 480 });

describe('describeMeta', () => {
  it('uses the words of each type, singular and plural', () => {
    expect(describeMeta(meta('flow', 1, 2))).toBe('1 nodo · 2 conexiones · 640×480 px');
    expect(describeMeta(meta('sequence', 3, 1))).toBe('3 participantes · 1 mensaje · 640×480 px');
    expect(describeMeta(meta('er', 2, 1))).toBe('2 entidades · 1 relación · 640×480 px');
    expect(describeMeta(meta('class', 3, 2))).toBe('3 clases · 2 relaciones · 640×480 px');
    expect(describeMeta(meta('state', 5, 4))).toBe('5 estados · 4 transiciones · 640×480 px');
    expect(describeMeta(meta('chart', 4, 2))).toBe('4 categorías · 2 series · 640×480 px');
    expect(describeMeta({ ...meta('chart', 3, 1), marks: 'points' })).toBe('3 puntos · 1 grupo · 640×480 px');
    expect(describeMeta({ ...meta('chart', 3, 2), marks: 'cells' })).toBe('3 columnas · 2 filas · 640×480 px');
    expect(describeMeta(meta('gantt', 2, 1))).toBe('2 tareas · 1 dependencia · 640×480 px');
  });

  it('types without edges show only their items', () => {
    expect(describeMeta(meta('mindmap', 7, 6))).toBe('7 ideas · 640×480 px');
    expect(describeMeta(meta('gitgraph', 1, 0))).toBe('1 commit · 640×480 px');
    expect(describeMeta(meta('wireframe', 2, 0))).toBe('2 pantallas · 640×480 px');
  });

  it('labels every kind and flags the visually editable ones', () => {
    for (const kind of [...DIAGRAM_TYPES, 'pages'] as const) expect(KIND_LABEL[kind]).toBeTruthy();
    expect(DIAGRAM_TYPES.filter(isVisualKind)).toEqual(['flow', 'architecture', 'er', 'class', 'state']);
  });
});
