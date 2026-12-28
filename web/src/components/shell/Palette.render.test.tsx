// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { Palette } from './Palette';

const drawn = vi.hoisted(() => ({ icons: 0 }));

vi.mock('./palette-items', async (load) => {
  const real = await load<typeof import('./palette-items')>();
  return {
    ...real,
    TechIcon: (props: Parameters<typeof real.TechIcon>[0]) => {
      drawn.icons++;
      return real.TechIcon(props);
    },
  };
});

setupDom();

const TECH = Array.from({ length: 40 }, (_, i) => ({ key: `t${i}`, title: `Tec ${i}`, category: i % 2 ? 'Datos' : 'Cómputo' }));

describe('Palette · rendimiento', () => {
  it('cerrados, los grupos no dibujan sus fichas; escribir en el documento no vuelve a dibujarlas', async () => {
    openPartDoc({ type: 'architecture', nodes: [{ id: 'a' }], edges: [] }, 'architecture');
    useWorkspace.setState({ vocab: { tech: TECH, icons: [], enums: {} } });
    render(<Palette />);
    expect(drawn.icons).toBe(0);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'tec');
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Tec \d+/ })).toHaveLength(40));
    await act(async () => new Promise((done) => setTimeout(done, 200)));
    drawn.icons = 0;
    for (let i = 0; i < 5; i++) act(() => useDoc.setState({ text: `${useDoc.getState().text} ` }));
    expect(drawn.icons).toBe(0);
  });
});
