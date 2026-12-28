// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { Workbench } from './Workbench';

vi.mock('../canvas/CanvasPanel', () => ({ CanvasPanel: () => null }));

setupDom();

describe('Workbench', () => {
  it.each([
    ['de pie', 390, 664],
    ['de lado', 844, 390],
  ])('con un panel abierto en un teléfono %s quita las islas del dibujo', (_, width, height) => {
    useUi.setState({ viewport: width, viewportHeight: height, showSide: false });
    const { container } = render(<Workbench />);
    const bench = container.querySelector('[data-workbench]');
    expect(bench?.hasAttribute('data-sheet')).toBe(false);
    act(() => useUi.getState().setSide(true));
    expect(bench?.hasAttribute('data-sheet')).toBe(true);
  });
});
