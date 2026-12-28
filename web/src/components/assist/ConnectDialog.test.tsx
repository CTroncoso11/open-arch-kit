// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionOf, DEFAULT_SETTINGS, KEY_STORAGE, useAssist } from '../../store/assist';
import { useMode } from '../../sync/mode';
import { json, notFound, setupDom, stubFetch } from '../../test/setup-dom';
import { SLOW_MS } from './AgentStatus';
import { ConnectDialog } from './ConnectDialog';
import { TOKENS_POLL_MS } from './useLiveTokens';
import { completionText } from '../../../../src/test-utils/model-service.ts';

setupDom();

const openDialog = (tab: 'editor' | 'agent' = 'editor'): void => {
  useAssist.setState({ connecting: tab });
  render(<ConnectDialog />);
};
const key = (): HTMLElement => screen.getByLabelText('Clave API');
const save = (): Promise<void> => userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

/** The dialog loads it on the first test of a key; loading it here keeps that time out of the waits. */
beforeAll(() => import('../../assist/transport'));

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  useMode.setState({ mode: 'cloud', google: false, guestDays: 7, apps: false });
  useAssist.setState({ connecting: undefined, settings: DEFAULT_SETTINGS, keys: {} });
});

describe('ConnectDialog: a model for the editor', () => {
  it('keeps one key per service, so no service gets the key of another', async () => {
    openDialog();
    await userEvent.type(key(), 'sk-ant-1');
    await userEvent.click(screen.getByRole('radio', { name: 'DeepSeek' }));
    expect(key()).toHaveProperty('value', '');
    expect(screen.getByLabelText('Modelo')).toHaveProperty('value', 'deepseek-flash');
    await userEvent.type(key(), 'sk-deep');
    expect(sessionStorage.getItem(KEY_STORAGE)).toBeNull();
    await save();
    const { settings, keys, connecting } = useAssist.getState();
    expect(connecting).toBeUndefined();
    expect(connectionOf(settings, keys)).toEqual({ provider: 'openai-compatible', model: 'deepseek-flash', key: 'sk-deep', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' });
    expect(connectionOf({ ...settings, service: 'anthropic' }, keys)).toMatchObject({ provider: 'anthropic', key: 'sk-ant-1' });
    expect(connectionOf({ ...settings, service: 'gemini' }, keys).key).toBe('');
  });

  it('keeps the keys in the tab unless they are to be remembered, and never with the settings', async () => {
    openDialog();
    await userEvent.type(key(), 'sk-x');
    await save();
    expect(sessionStorage.getItem(KEY_STORAGE)).toContain('sk-x');
    expect(localStorage.getItem(KEY_STORAGE)).toBeNull();
    useAssist.getState().connect({ ...useAssist.getState().settings, remember: true }, useAssist.getState().keys);
    expect(localStorage.getItem(KEY_STORAGE)).toContain('sk-x');
    expect(sessionStorage.getItem(KEY_STORAGE)).toBeNull();
    expect(localStorage.getItem('oak-assist') ?? '').not.toContain('sk-x');
    useAssist.getState().connect(useAssist.getState().settings, {});
    expect(localStorage.getItem(KEY_STORAGE)).toBeNull();
  });

  it('closing without saving changes nothing', async () => {
    openDialog();
    await userEvent.type(key(), 'sk-x');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(useAssist.getState()).toMatchObject({ connecting: undefined, keys: {}, settings: DEFAULT_SETTINGS });
  });

  it('tests the key with the chosen service and says what is wrong', async () => {
    let status = 400;
    const calls = stubFetch(() => (status === 400 ? json([{ error: { message: 'Please pass a valid API key' } }], 400) : new Response(completionText([{ content: 'ok' }]))));
    openDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Gemini' }));
    const test = screen.getByRole('button', { name: 'Probar' });
    expect(test.hasAttribute('disabled')).toBe(true);
    await userEvent.type(key(), 'AIza1');
    await userEvent.click(test);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Gemini rechazó la clave'));
    status = 200;
    await userEvent.click(test);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Funciona'));
    expect(calls.map((c) => c.url)).toEqual(Array(2).fill('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'));
    await userEvent.type(key(), '2');
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

describe('ConnectDialog: an agent of the user', () => {
  const token = (id: string, name: string, lastUsedAt: string | null) => ({ id, name, createdAt: '2026-12-24T10:00:00Z', lastUsedAt });
  const command = (): string | null => screen.getByLabelText('Comando').textContent;
  const status = (): string | null => screen.getByLabelText('Comprueba la conexión').textContent;
  const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  let tokens: ReturnType<typeof token>[] = [];
  let down = false;
  const start = async (): Promise<ReturnType<typeof stubFetch>> => {
    const calls = stubFetch(({ url }) => (url !== '/api/cloud/tokens' ? notFound() : down ? json({ error: 'down' }, 503) : json(tokens)));
    openDialog('agent');
    await wait(0);
    return calls;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    tokens = [];
    down = false;
  });
  afterEach(() => void vi.useRealTimers());

  it('gives one line to copy, without a token', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const calls = await start();
    expect(command()).toBe(`npx -y open-arch-kit@latest connect --to ${location.origin}`);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    await wait(0);
    expect(writeText).toHaveBeenCalledWith(command());
    expect(screen.getByRole('button', { name: 'Copiado' })).toBeTruthy();
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  });

  it('gives the address for the apps of the internet only where the server takes them', async () => {
    await start();
    expect(screen.queryByLabelText('Dirección')).toBeNull();
    act(() => useMode.setState({ apps: true }));
    expect(screen.getByLabelText('Dirección').textContent).toBe(`${location.origin}/mcp`);
    expect(command()).toContain('connect --to');
    for (const app of ['Claude', 'ChatGPT', 'Gemini']) expect(screen.getByText(app)).toBeTruthy();
  });

  it('follows on its own what happens in the terminal: authorized, then connected', async () => {
    tokens = [token('old', 'Codex · PC', '2026-12-20T10:00:00Z')];
    await start();
    await wait(TOKENS_POLL_MS);
    expect(status()).toBe('Aquí se verá solo cuando tu agente se conecte.');
    tokens = [token('new', 'Claude Code · PC', null), ...tokens];
    await wait(TOKENS_POLL_MS);
    expect(status()).toBe('Esperando a tu agente…');
    tokens = [token('new', 'Claude Code · PC', '2026-12-24T10:01:00Z'), ...tokens.slice(1)];
    await wait(TOKENS_POLL_MS);
    expect(status()).toBe('Tu agente está conectado.');
  });

  it('says what to look at a minute after the authorization, and takes it away when the agent comes in', async () => {
    await start();
    await wait(SLOW_MS * 2);
    expect(screen.queryByText('Todavía nada. Revisa esto:')).toBeNull();
    tokens = [token('new', 'Claude Code', null)];
    await wait(TOKENS_POLL_MS);
    await wait(SLOW_MS);
    expect(screen.getByText('Todavía nada. Revisa esto:')).toBeTruthy();
    tokens = [token('new', 'Claude Code', '2026-12-24T10:01:00Z')];
    await wait(TOKENS_POLL_MS);
    expect(screen.queryByText('Todavía nada. Revisa esto:')).toBeNull();
  });

  it('goes on asking after a failure of the server, and stops when the dialog closes', async () => {
    const calls = await start();
    down = true;
    await wait(TOKENS_POLL_MS);
    expect(screen.queryByRole('alert')).toBeNull();
    down = false;
    tokens = [token('new', 'Claude Code', '2026-12-24T10:01:00Z')];
    await wait(TOKENS_POLL_MS);
    expect(status()).toBe('Tu agente está conectado.');
    act(() => useAssist.setState({ connecting: undefined }));
    const before = calls.length;
    await wait(TOKENS_POLL_MS * 3);
    expect(calls).toHaveLength(before);
  });

  it('lists the agents that came in before, the last one first, without the tokens never used', async () => {
    tokens = [token('a', 'Codex', '2026-12-20T10:00:00Z'), token('b', 'Never', null), token('c', 'Claude Code', '2026-12-23T10:00:00Z')];
    await start();
    const names = [...screen.getByRole('region', { name: 'Tus agentes' }).querySelectorAll('li')].map((li) => li.textContent);
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('Claude Code');
    expect(names[1]).toContain('Codex');
  });

  it.each([
    ['files', 'npx -y open-arch-kit@latest connect --local'],
    ['local', `npx -y open-arch-kit@latest connect --to ${location.origin}`],
  ] as const)('on this computer (%s) asks for no authorization', async (mode, line) => {
    useMode.setState({ mode });
    const calls = await start();
    expect(command()).toBe(line);
    expect(screen.queryByText('Autoriza en el navegador')).toBeNull();
    expect(screen.queryByLabelText('Comprueba la conexión')).toBeNull();
    expect(calls).toEqual([]);
  });
});
