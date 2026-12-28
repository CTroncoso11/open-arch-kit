// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { setupDom, stubFetch } from '../../test/setup-dom';
import { AGENT_TOAST_MS, AgentToast } from './AgentToast';

setupDom();

const BEFORE = '{"type":"flow","nodes":[{"id":"a"}],"edges":[]}';
const AFTER = '{"type":"flow","nodes":[{"id":"a","label":"Hola"}],"edges":[]}';

function agentWrote(): Record<string, string> {
  const disk: Record<string, string> = { 'flow.json': AFTER };
  stubFetch((call) => {
    if (call.method === 'PUT' && typeof call.body === 'object' && call.body !== null && 'text' in call.body && typeof call.body.text === 'string') {
      disk['flow.json'] = call.body.text;
      return new Response(null, { status: 204 });
    }
    return new Response(disk['flow.json']);
  });
  useDoc.setState({ file: 'flow.json', text: BEFORE, saved: BEFORE, autosave: false });
  return disk;
}

describe('AgentToast', () => {
  it('announces the agent change and Deshacer restores and saves the previous text', async () => {
    const disk = agentWrote();
    render(<AgentToast />);
    await act(() => useDoc.getState().onDiskChange('a: label'));
    expect(useDoc.getState().text).toBe(AFTER);
    expect(screen.getByRole('status', { name: 'Cambio del agente' }).textContent).toContain('El agente cambió flow.json: a: label');

    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    await vi.waitFor(() => expect(disk['flow.json']).toBe(BEFORE));
    expect(useDoc.getState()).toMatchObject({ text: BEFORE, saved: BEFORE, saveState: 'saved' });
    expect(screen.queryByRole('status', { name: 'Cambio del agente' })).toBeNull();
  });

  it('shows no Deshacer for a change to another file and closes with its button', async () => {
    agentWrote();
    render(<AgentToast />);
    act(() => useDoc.getState().noteAgentChange('otro.oak', 'crea otro'));
    expect(screen.getByRole('status', { name: 'Cambio del agente' }).textContent).toContain('El agente cambió otro.oak: crea otro');
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar aviso del agente' }));
    expect(screen.queryByRole('status', { name: 'Cambio del agente' })).toBeNull();
  });

  it('hides itself after a while', () => {
    vi.useFakeTimers();
    try {
      render(<AgentToast />);
      act(() => useDoc.getState().noteAgentChange('otro.oak', 'x'));
      expect(screen.getByRole('status', { name: 'Cambio del agente' })).toBeTruthy();
      act(() => vi.advanceTimersByTime(AGENT_TOAST_MS));
      expect(screen.queryByRole('status', { name: 'Cambio del agente' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
