// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../../../../src/model/index.ts';

const calls = vi.hoisted(() => ({ count: 0, params: [] as unknown[] }));

vi.mock('oak-format/engine/render/shape-geometry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('oak-format/engine/render/shape-geometry.js')>();
  return {
    ...actual,
    drawGeometry: (...args: Parameters<typeof actual.drawGeometry>) => {
      calls.count++;
      calls.params.push(args[2]);
      return actual.drawGeometry(...args);
    },
  };
});

import { CATALOG } from '../../../../src/model/index.ts';
import { CatalogThumb, clearCatalogThumbCache } from './CatalogThumb';

beforeEach(() => {
  calls.count = 0;
  calls.params.length = 0;
  clearCatalogThumbCache();
});

describe('CatalogThumb cache', () => {
  it('calls drawGeometry once per entry id even across renders', () => {
    const entry = CATALOG.find((e) => e.id === 'flow-database');
    if (!entry) throw new Error('sin flow-database');
    const first = render(<CatalogThumb entry={entry} />);
    state(entry);
    expect(calls.count).toBe(1);
    const second = render(<CatalogThumb entry={entry} />);
    state(entry);
    expect(calls.count).toBe(1);
    first.rerender(<CatalogThumb entry={entry} />);
    expect(calls.count).toBe(1);
    first.unmount();
    second.unmount();
  });

  function state(_entry: CatalogEntry): void {
    expect(_entry.id).toBeTruthy();
  }

  it('passes entry params, draws dash and line markers for arrows', () => {
    const entry: CatalogEntry = {
      id: 'test-line-arrow',
      label: 'Flecha',
      kind: 'free',
      family: 'general',
      priority: 'M',
      item: { type: 'shape', id: 'test-line-arrow' },
      geometry: 'line',
      params: { radius: 2 },
      size: { w: 160, h: 0 },
      aspect: 'free',
      keywords: ['flecha'],
      match: { kind: 'arrow' },
      create: { into: 'shape', base: 'flecha', fields: { kind: 'arrow', end: 'arrow', line: 'dashed' } },
    };
    const { container } = render(<CatalogThumb entry={entry} />);
    expect(calls.count).toBe(1);
    expect(calls.params[0]).toMatchObject({ params: { radius: 2 } });
    const svg = container.querySelector('svg');
    expect(svg?.querySelector('path[stroke-dasharray="6 4"]')).not.toBeNull();
    const paths = [...(svg?.querySelectorAll('path') ?? [])];
    expect(paths.length).toBeGreaterThanOrEqual(2);
    expect(paths.some((p) => p.getAttribute('fill') === 'currentColor')).toBe(true);
  });
});
