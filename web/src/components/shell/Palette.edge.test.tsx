// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EdgePreset } from '../../../../src/model/index.ts';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';

const runCalls = vi.hoisted(() => [] as { name: string; args: unknown }[]);

vi.mock('../../commands/run', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../commands/run')>();
  return {
    ...actual,
    runUi: (name: string, args: unknown, opts?: Parameters<typeof actual.runUi>[2]) => {
      runCalls.push({ name, args });
      return actual.runUi(name, args, opts);
    },
  };
});

import { EdgeTile } from './Palette';

setupDom();

const PRESET: EdgePreset = {
  id: 'test-preset',
  label: 'Conexión de prueba',
  family: 'general',
  keywords: ['prueba'],
  edge: { end: 'arrow' },
};

describe('EdgeTile', () => {
  beforeEach(() => {
    runCalls.length = 0;
  });

  it('arms the next connection on click and clears it with a second click', async () => {
    useSelection.getState().clear();
    render(<EdgeTile preset={PRESET} />);
    const tile = screen.getByRole('button', { name: 'Conexión de prueba' });
    expect(tile.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(tile);
    expect(useUi.getState().edgePreset).toBe('test-preset');
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(tile);
    expect(useUi.getState().edgePreset).toBeUndefined();
    expect(runCalls).toEqual([]);
  });

  it('styles the selected edge with the preset when an edge is selected', async () => {
    useSelection.getState().select({ kind: 'edge', index: 2 });
    render(<EdgeTile preset={PRESET} />);
    await userEvent.click(screen.getByRole('button', { name: 'Conexión de prueba' }));
    expect(runCalls).toEqual([{ name: 'style', args: { ids: ['edges.2'], preset: 'test-preset' } }]);
    expect(useUi.getState().edgePreset).toBeUndefined();
  });
});
