import { describe, expect, it } from 'vitest';
import { describeComments, listComments } from './comments.js';
import { toJson } from './canvas-ops.js';

const flow = (comments: unknown[]): Record<string, unknown> => ({ type: 'flow', nodes: [{ id: 'a' }], edges: [], comments });

describe('listComments', () => {
  it('lists the comments of a diagram, unresolved first, with their JSON path and defaults', () => {
    const root = toJson(
      flow([
        { id: 'c1', x: 10, y: 20, text: 'Listo', resolved: true },
        { id: 'c2', x: 0, y: 0, on: 'a', by: 'Ana', at: '2026-12-14T10:00:00Z', text: '¿Esto va?' },
      ]),
    );
    const out = listComments(root);
    expect(out.map((e) => [e.comment.id, e.path])).toEqual([
      ['c2', 'comments.1'],
      ['c1', 'comments.0'],
    ]);
    expect(out[0]?.comment).toMatchObject({ on: 'a', resolved: false, replies: [] });
    expect(out[0]?.page).toBeUndefined();
  });

  it('walks the inline pages of a pages document and skips file references and malformed comments', () => {
    const root = toJson({
      type: 'pages',
      pages: [
        { id: 'uno', name: 'Uno', diagram: flow([{ id: 'p1', x: 1, y: 2, text: 'hola' }, { id: 'mal', text: 'sin punto' }]) },
        { id: 'dos', name: 'Dos', diagram: { file: 'otro.json' } },
        { id: 'tres', name: 'Tres', diagram: flow([{ id: 'p3', x: 5, y: 6, text: 'chao', resolved: true }]) },
      ],
    });
    expect(listComments(root).map((e) => [e.comment.id, e.page, e.path])).toEqual([
      ['p1', 'uno', 'pages.0.diagram.comments.0'],
      ['p3', 'tres', 'pages.2.diagram.comments.0'],
    ]);
  });

  it('is empty for a diagram without comments', () => {
    expect(listComments(toJson({ type: 'flow', nodes: [], edges: [] }))).toEqual([]);
  });
});

describe('describeComments', () => {
  it('names the element or point, the author, the state and every reply', () => {
    const text = describeComments(
      listComments(
        toJson(
          flow([
            { id: 'c1', x: 12.4, y: 30, text: 'Mover', resolved: true },
            { id: 'c2', x: 0, y: 0, on: 'a', by: 'Ana', text: '¿Cloud Run?', replies: [{ by: 'agente', text: 'Sí' }] },
          ]),
        ),
      ),
    );
    expect(text.split('\n')).toEqual([
      'Comentarios (2 · 1 sin resolver):',
      '- c2 (sobre a): Ana: "¿Cloud Run?"',
      '    ↳ agente: "Sí"',
      '- c1 (en 12,30) · resuelto: anónimo: "Mover"',
    ]);
  });

  it('says when there are none', () => {
    expect(describeComments([])).toBe('Comentarios: (ninguno)');
  });
});
