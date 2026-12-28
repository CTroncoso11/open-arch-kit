// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PresencePeer } from '../../api/schemas';
import { useDoc } from '../../store/doc';
import { usePresence } from '../../store/presence';
import { setupDom } from '../../test/setup-dom';
import { PresenceChips } from './PresenceChips';

setupDom();

const peer = (clientId: string, name: string, file: string | null, over: Partial<PresencePeer> = {}): PresencePeer => ({
  clientId,
  name,
  color: '#1864ab',
  file,
  page: null,
  selection: [],
  cursor: null,
  at: 1,
  ...over,
});

describe('PresenceChips', () => {
  it('shows people on the same file first, dims the others with their file, and the agent', () => {
    useDoc.setState({ file: 'a.json' });
    usePresence.setState({
      me: { name: 'Ana Pérez', color: '#c2255c' },
      peers: { x: peer('x', 'Zoe', 'b.json'), y: peer('y', 'Invitado 42', 'a.json'), agent: peer('agent', 'Claude', 'a.json', { agent: true }) },
    });
    render(<PresenceChips />);
    const list = within(screen.getByRole('group', { name: 'Personas en el panel' })).getAllByRole('listitem');
    expect(list.map((li) => [li.textContent, li.getAttribute('title')])).toEqual([
      ['CL', 'Claude (agente)'],
      ['42', 'Invitado 42'],
      ['ZO', 'Zoe · en b.json'],
    ]);
    expect(list[2]?.className).toContain('opacity-45');
    expect(screen.getByRole('button', { name: 'Tu nombre: Ana Pérez. Cambiar' }).textContent).toBe('AP');
  });

  it('renames on click + Enter, and Escape keeps the old name', async () => {
    usePresence.setState({ me: { name: 'Invitado 7', color: '#c2255c' } });
    render(<PresenceChips />);
    await userEvent.click(screen.getByRole('button', { name: /Tu nombre: Invitado 7/ }));
    const input = screen.getByRole('textbox', { name: 'Tu nombre' });
    await userEvent.clear(input);
    await userEvent.type(input, 'Bea{Enter}');
    expect(usePresence.getState().me.name).toBe('Bea');
    expect(screen.queryByRole('textbox')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /Tu nombre: Bea/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Tu nombre' }), 'xyz{Escape}');
    expect(usePresence.getState().me.name).toBe('Bea');
    expect(screen.getByRole('button', { name: /Tu nombre: Bea/ })).toBeTruthy();
  });
});
