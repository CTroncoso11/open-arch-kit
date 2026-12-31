// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { opensDiagram, Workbench } from './load-workbench';

vi.mock('./Workbench', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

setupDom();

describe('the editor, that loads apart', () => {
  it('comes at once for the addresses that open a diagram, and waits on the other screens', () => {
    expect(['#/d/abc', '#/s/token', '#/new', '#orders.json', '#folder%2Forders.oak'].map(opensDiagram)).toEqual([true, true, true, true, true]);
    expect(['', '#', '#/', '#/p', '#/legal/terms', '#/t/invite', '#/c/code'].map(opensDiagram)).toEqual(Array(7).fill(false));
  });

  it('says it when it cannot load, with the way out, and does not leave an empty page', async () => {
    render(
      <Suspense fallback={null}>
        <Workbench />
      </Suspense>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo cargar el editor');
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeTruthy();
  });
});
