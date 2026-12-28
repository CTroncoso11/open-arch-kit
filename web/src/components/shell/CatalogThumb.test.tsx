// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CATALOG, elementLook } from '../../../../src/model/index.ts';
import { CatalogThumb } from './CatalogThumb';

describe('CatalogThumb', () => {
  it('dibuja todas las entradas del catálogo sin errores', () => {
    for (const entry of CATALOG) {
      const { container, unmount } = render(<CatalogThumb entry={entry} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.children.length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('centra las formas de proporción fija', () => {
    const entry = CATALOG.find((e) => e.id === 'flow-start');
    expect(entry).toBeDefined();
    if (!entry) return;
    const { container } = render(<CatalogThumb entry={entry} />);
    const ellipse = container.querySelector('ellipse');
    const [, tx, ty, scale] = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(container.querySelector('g')?.getAttribute('transform') ?? '') ?? [];
    expect(Number(tx) + Number(ellipse?.getAttribute('cx')) * Number(scale)).toBeCloseTo(20);
    expect(Number(ty) + Number(ellipse?.getAttribute('cy')) * Number(scale)).toBeCloseTo(14);
  });

  it('pinta con el color del texto, sobre la superficie del panel o con los colores del lienzo', () => {
    for (const entry of CATALOG) {
      const { container, unmount } = render(<CatalogThumb entry={entry} />);
      const parts = [...container.querySelectorAll('path, rect, ellipse')];
      if (entry.geometry !== 'text') expect(parts.length, entry.id).toBeGreaterThan(0);
      const look = elementLook(entry);
      const allowed = ['none', 'currentColor', 'var(--color-white, #ffffff)', ...(look ? [look.fill, '#ffffff'] : [])];
      for (const part of parts) {
        expect(allowed, entry.id).toContain(part.getAttribute('fill'));
        const stroke = part.getAttribute('stroke');
        if (stroke) expect(stroke, `${entry.id}: stroke`).toBe('currentColor');
      }
      unmount();
    }
  });

  it('dibuja Fork/Join de pie, como sale en un diagrama hacia la derecha', () => {
    const entry = CATALOG.find((e) => e.id === 'flow-fork-join');
    expect(entry).toBeDefined();
    if (!entry) return;
    const { container } = render(<CatalogThumb entry={entry} />);
    const bar = container.querySelector('rect');
    const width = Number(bar?.getAttribute('width'));
    const height = Number(bar?.getAttribute('height'));
    expect(height).toBeGreaterThan(width * 4);
    expect(bar?.getAttribute('fill')).toBe('currentColor');
  });
});
