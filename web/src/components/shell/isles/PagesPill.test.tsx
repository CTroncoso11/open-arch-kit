// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { PreviewMeta } from '../../../api/schemas';
import { usePreview } from '../../../store/preview';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { openPartDoc } from '../../inspector/parts/test-utils';
import { PagesPill } from './PagesPill';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
const META: PreviewMeta = { kind: 'flow', nodes: 7, edges: 6, width: 800, height: 600 };
const COUNT = '7 nodos, 6 conexiones';

const at = (width: number): void => {
  useUi.setState({ viewport: width, viewportHeight: 900 });
};

beforeEach(() => usePreview.setState({ meta: META }));

describe('PagesPill', () => {
  it('a diagram without pages shows only the count on a desktop', () => {
    at(1440);
    openPartDoc(FLOW, 'flow');
    render(<PagesPill />);
    expect(screen.getByRole('group', { name: 'Páginas' }).textContent).toBe(COUNT);
    expect(screen.getByText(COUNT).getAttribute('data-tip')).toContain('800×600 px');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it.each([820, 390])('a diagram without pages has no pill at %i px', (width) => {
    at(width);
    openPartDoc(FLOW, 'flow');
    const { container } = render(<PagesPill />);
    expect(container.firstChild).toBeNull();
  });

  it.each([
    [1440, true],
    [820, false],
    [390, false],
  ])('a pages document has its tabs at %i px, and the count only on a desktop', (width, hasCount) => {
    at(width);
    openPartDoc({ type: 'pages', pages: [{ id: 'p1', name: 'Compra', diagram: FLOW }] }, 'pages');
    render(<PagesPill />);
    expect(screen.getByRole('tab', { name: 'Compra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agregar página' })).toBeTruthy();
    expect(screen.queryByText(COUNT) !== null).toBe(hasCount);
  });
});
