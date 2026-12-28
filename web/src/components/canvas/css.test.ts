// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DENSE_CSS, DENSE_NODES, FRAME_CSS, markDense } from './css';

const withNodes = (n: number): Document => {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = `<svg data-oak="flow">${'<g class="oak-node"></g>'.repeat(n)}</svg>`;
  return doc;
};

describe('markDense', () => {
  it('marca el dibujo con muchos nodos', () => {
    const doc = withNodes(DENSE_NODES);
    markDense(doc);
    expect(doc.body.classList.contains('oak-dense')).toBe(true);
  });

  it('deja un dibujo pequeño con sus sombras', () => {
    const doc = withNodes(DENSE_NODES - 1);
    doc.body.classList.add('oak-dense');
    markDense(doc);
    expect(doc.body.classList.contains('oak-dense')).toBe(false);
  });

  it('quita el filtro de sombra pero no el resplandor de la selección', () => {
    expect(FRAME_CSS).toContain(DENSE_CSS);
    expect(DENSE_CSS).toContain(':not(.oak-sel)');
    expect(DENSE_CSS).toContain('filter:none');
  });

  it('estila las asas de tamaño con el color de la selección y distingue las laterales', () => {
    expect(FRAME_CSS).toContain('.oak-ov .rsz{');
    expect(FRAME_CSS).toContain('stroke:var(--oak-brand)');
    expect(FRAME_CSS).toContain('.oak-ov .rsz[data-handle=n],.oak-ov .rsz[data-handle=s]{cursor:ns-resize}');
    expect(FRAME_CSS).toContain('.oak-ov .rsz[data-handle=e],.oak-ov .rsz[data-handle=w]{cursor:ew-resize}');
  });
});
