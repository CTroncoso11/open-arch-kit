// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { PreviewMeta } from '../../../api/schemas';
import { useDoc } from '../../../store/doc';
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
  it.each([1440, 820, 390])('a diagram shows its only page and the way to add another one at %i px', (width) => {
    at(width);
    openPartDoc(FLOW, 'flow');
    render(<PagesPill />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Página 1']);
    expect(screen.getByRole('button', { name: 'Agregar página' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Eliminar/ })).toBeNull();
  });

  it('who cannot change the document sees its pages, without the button to add one', () => {
    at(1440);
    openPartDoc(FLOW, 'flow');
    useDoc.setState({ access: 'view' });
    render(<PagesPill />);
    expect(screen.getByRole('tab', { name: 'Página 1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Agregar página' })).toBeNull();
    useDoc.setState({ access: 'edit' });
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
