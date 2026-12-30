// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useComments } from '../../../store/comments';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { openPartDoc } from '../../inspector/parts/test-utils';
import { closeSide } from '../side-panels';
import { Rail } from './Rail';
import { renderWithActions } from './test-utils';

setupDom();

const comment = (id: string, resolved: boolean) => ({ id, x: 0, y: 0, by: 'Ana', at: '2026-12-14T10:00:00Z', text: 'x', resolved });

beforeEach(() => openPartDoc({ type: 'flow', nodes: [], edges: [], comments: [comment('c1', false), comment('c2', true)] }, 'flow'));

afterEach(() => closeSide());

describe('the rail of panels', () => {
  it('has every panel, with the open comments counted', () => {
    renderWithActions(<Rail />);
    const buttons = within(screen.getByRole('toolbar', { name: 'Paneles' })).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Código', 'Propiedades', 'Biblioteca', 'Comentarios (1)', 'Revisión visual', 'Editar los pasos']);
  });

  it('opens one panel at a time and marks it', async () => {
    renderWithActions(<Rail />);
    const comments = screen.getByRole('button', { name: /Comentarios/ });
    await userEvent.click(comments);
    expect(useComments.getState().open).toBe(true);
    expect(comments.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Propiedades' }));
    expect(useComments.getState().open).toBe(false);
    expect(useUi.getState().showSide).toBe(true);
    expect(screen.getByRole('button', { name: 'Propiedades' }).getAttribute('aria-pressed')).toBe('true');
  });
});
