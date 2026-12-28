// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTools } from '../../../store/tools';
import { setupDom } from '../../../test/setup-dom';
import { openPartDoc } from '../../inspector/parts/test-utils';
import { SideDock } from './SideDock';
import { renderWithActions } from './test-utils';

setupDom();

beforeEach(() => openPartDoc({ type: 'flow', nodes: [], edges: [] }, 'flow'));

describe('the dock on the side of a tablet', () => {
  it('is a vertical toolbar with the tools and the shapes, and marks the chosen one', async () => {
    renderWithActions(<SideDock />);
    const toolbar = screen.getByRole('toolbar', { name: 'Herramientas' });
    expect(toolbar.getAttribute('aria-orientation')).toBe('vertical');
    expect(within(toolbar).getAllByRole('button')).toHaveLength(8);
    const mark = toolbar.querySelector<HTMLElement>('[data-highlight]');
    await userEvent.click(screen.getByRole('button', { name: 'Elipse' }));
    expect(useTools.getState().tool).toBe('ellipse');
    expect(screen.getByRole('button', { name: 'Elipse' }).dataset.chosen).toBe('true');
    expect(mark?.hidden).toBe(false);
  });
});
