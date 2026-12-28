// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudDoc, Member, Team } from '../../api/cloud';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useUi } from '../../store/ui';
import type { CloudDocRef, OpenOptions } from '../../sync/session';
import { useMode } from '../../sync/mode';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import { json, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { resetTemplateCache } from '../shell/start/templates';
import { CloudApp } from './CloudApp';
import { CloudStart } from './CloudStart';
import { createDoc, useCloud } from './state';

const session = vi.hoisted(() => ({
  openCloudDoc: vi.fn(async (_doc: CloudDocRef, _options?: OpenOptions): Promise<void> => undefined),
  closeCloudDoc: vi.fn(),
  readLocalCopy: vi.fn(async (): Promise<JsonObject | undefined> => undefined),
}));

vi.mock('../../sync/session', () => session);

setupDom();

const ACME: Team = { id: 't1', name: 'Acme', role: 'admin', members: 2, createdAt: '2026-12-01T10:00:00Z' };
const OTRO: Team = { id: 't2', name: 'Otro', role: 'member', members: 3, createdAt: '2026-12-02T10:00:00Z' };
const ANA = { id: 'u1', name: 'Ana', kind: 'google' as const };

const doc = (id: string, title: string, extra: Partial<CloudDoc> = {}): CloudDoc => ({ id, title, format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'edit', ...extra });
const MINE = doc('d1', 'Pedidos', { role: 'owner' });
const TEAM_DOC = doc('d2', 'Pagos', { team: { id: 't1', name: 'Acme' } });
const OTHER_DOC = doc('d3', 'Bodega', { team: { id: 't2', name: 'Otro' } });

const MEMBERS: Member[] = [
  { id: 'u1', name: 'Ana', kind: 'google', role: 'admin', joinedAt: '2026-12-01T10:00:00Z' },
  { id: 'u2', name: 'Beto', kind: 'google', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
];

/** The fake server; `extra` answers first when it returns a response. */
function server(extra?: (call: FetchCall) => Response | undefined): FetchCall[] {
  return stubFetch((call) => {
    const answer = extra?.(call);
    if (answer) return answer;
    const { url, method } = call;
    if (url === '/api/cloud/me') return json(ANA);
    if (url === '/api/cloud/teams' && method === 'GET') return json([ACME, OTRO]);
    if (url === '/api/cloud/docs' && method === 'GET') return json([MINE, TEAM_DOC, OTHER_DOC]);
    if (url === '/api/cloud/docs?team=t1') return json([TEAM_DOC]);
    if (url === '/api/cloud/docs?team=t2') return json([OTHER_DOC]);
    if (url === '/api/cloud/teams/t1/members') return json(MEMBERS);
    if (url === '/api/cloud/teams/t2/members') return json(MEMBERS.map((m) => ({ ...m, role: m.id === 'u1' ? 'member' : 'admin' })));
    if (url === '/api/cloud/teams/t1/invites' && method === 'GET') return json([]);
    if (url === panelDataUrl('templates/es.json')) return json([]);
    if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
    return json({}, 200);
  });
}

beforeEach(() => {
  resetPanelDataCache();
  resetTemplateCache();
  localStorage.clear();
  sessionStorage.clear();
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: ANA, docs: [], listed: false, listError: '', current: undefined, teams: [ACME, OTRO], space: null });
});

afterEach(() => vi.restoreAllMocks());

const rows = (): HTMLElement[] => within(screen.getByRole('list', { name: 'Documentos' })).getAllByRole('listitem');

describe('space switcher', () => {
  it('shows every document with its team chip, and one team without it', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<CloudStart />);
    await screen.findByRole('link', { name: /Bodega/ });
    expect(screen.getByRole('link', { name: /Pagos/ }).textContent).toContain('Acme');
    expect(screen.getByRole('link', { name: /Pedidos/ }).textContent).not.toContain('Acme');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Espacio' }), 'Acme');
    expect(await screen.findByRole('heading', { name: 'Acme', level: 1 })).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByRole('link', { name: /Pagos/ }).textContent).not.toContain('Acme');
    expect(calls.some((c) => c.url === '/api/cloud/docs?team=t1')).toBe(true);
    expect(localStorage.getItem('oak-space')).toBe('t1');
  });

  it('guests have no spaces', async () => {
    server();
    useCloud.setState({ user: { id: 'g1', name: 'Gus', kind: 'guest' }, teams: [] });
    render(<CloudStart />);
    await screen.findByRole('link', { name: /Pedidos/ });
    expect(screen.queryByRole('combobox', { name: 'Espacio' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mover/ })).toBeNull();
  });

  it('an admin of the team may delete and move its documents; a member may not', async () => {
    server();
    render(<CloudStart />);
    await screen.findByRole('link', { name: /Bodega/ });
    expect(screen.getByRole('button', { name: 'Borrar Pagos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mover Pagos a un espacio' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar Bodega' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover Bodega a un espacio' })).toBeNull();
  });

  it('a new document made inside a team goes to that team', async () => {
    const calls = server(({ url, method }) => (url === '/api/cloud/docs' && method === 'POST' ? json({ id: 'd9' }) : undefined));
    useCloud.setState({ space: 't1' });
    await createDoc({ title: 'Nuevo', format: 'json', content: { type: 'flow' } });
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Nuevo', format: 'json', content: { type: 'flow' }, teamId: 't1' });
  });

  it('a team the user left drops back to every document', async () => {
    server(({ url }) => (url === '/api/cloud/teams' ? json([OTRO]) : undefined));
    useCloud.setState({ space: 't1' });
    await useCloud.getState().loadTeams();
    expect(useCloud.getState().space).toBeNull();
  });
});

describe('losing a team while its list is shown', () => {
  it('a team list the server refuses (removed) drops to every document and forgets the team', async () => {
    const calls = server(({ url }) => {
      if (url === '/api/cloud/docs?team=t2') return json({ error: 'El espacio no existe o no eres miembro.' }, 404);
      if (url === '/api/cloud/teams') return json([ACME]);
      return undefined;
    });
    useCloud.setState({ space: 't2' });
    await useCloud.getState().refresh();
    await waitFor(() => expect(useCloud.getState().teams).toEqual([ACME]));
    expect(useCloud.getState().space).toBeNull();
    expect(calls.some((c) => c.url === '/api/cloud/docs')).toBe(true);
  });
});

describe('moving a document', () => {
  it('moves the owner\'s document into a team', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<CloudStart />);
    await user.click(await screen.findByRole('button', { name: 'Mover Pedidos a un espacio' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Mover «Pedidos»' }));
    expect(dialog.getByRole('radio', { name: /Mis diagramas/ })).toHaveProperty('checked', true);
    expect(dialog.getByRole('button', { name: 'Mover' })).toHaveProperty('disabled', true);
    await user.click(dialog.getByRole('radio', { name: 'Acme' }));
    await user.click(dialog.getByRole('button', { name: 'Mover' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toEqual({ url: '/api/cloud/docs/d1/team', method: 'PUT', body: { teamId: 't1' } }));
    await waitFor(() => expect(useUi.getState().toast).toBe('«Pedidos» se movió a «Acme»'));
  });

  it('shows why the server refused', async () => {
    server(({ method }) => (method === 'PUT' ? json({ error: 'Solo el dueño del documento o un admin de su espacio puede moverlo.' }, 403) : undefined));
    const user = userEvent.setup();
    render(<CloudStart />);
    await user.click(await screen.findByRole('button', { name: 'Mover Pagos a un espacio' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Mover «Pagos»' }));
    await user.click(dialog.getByRole('radio', { name: /Sin espacio/ }));
    await user.click(dialog.getByRole('button', { name: 'Mover' }));
    expect(await dialog.findByText('Solo el dueño del documento o un admin de su espacio puede moverlo.')).toBeTruthy();
  });
});

describe('team dialog', () => {
  async function openTeam(space: string): Promise<ReturnType<typeof within>> {
    useCloud.setState({ space });
    const user = userEvent.setup();
    render(<CloudStart />);
    const name = space === 't1' ? 'Acme' : 'Otro';
    await user.click(await screen.findByRole('button', { name: `Gestionar ${name}` }));
    return within(await screen.findByRole('dialog', { name: `Espacio «${name}»` }));
  }

  it('lets an admin change roles, remove members, invite and revoke', async () => {
    const calls = server(({ url, method }) => {
      if (url === '/api/cloud/teams/t1/invites' && method === 'POST')
        return json({ id: 'i1', role: 'admin', createdAt: '2026-12-17T10:00:00Z', expiresAt: '2026-12-20T10:00:00Z', token: 'tok', url: 'http://x/#/t/tok' });
      return undefined;
    });
    const user = userEvent.setup();
    const dialog = await openTeam('t1');
    expect(await dialog.findByText('Ana (tú)')).toBeTruthy();

    await user.selectOptions(dialog.getByRole('combobox', { name: 'Rol de Beto' }), 'Admin');
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toEqual({ url: '/api/cloud/teams/t1/members/u2', method: 'PATCH', body: { role: 'admin' } }));

    await user.click(dialog.getByRole('button', { name: 'Quitar a Beto' }));
    await user.click(dialog.getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/cloud/teams/t1/members/u2')).toBe(true));
    expect(dialog.queryByRole('button', { name: 'Quitar a Ana' })).toBeNull();

    await user.click(dialog.getByRole('radio', { name: 'Admin' }));
    const days = dialog.getByRole('spinbutton', { name: 'Expira en (días)' });
    await user.clear(days);
    await user.type(days, '3');
    await user.click(dialog.getByRole('button', { name: 'Crear invitación' }));
    expect(await dialog.findByDisplayValue('http://x/#/t/tok')).toBeTruthy();
    expect(calls.find((c) => c.url === '/api/cloud/teams/t1/invites' && c.method === 'POST')?.body).toEqual({ role: 'admin', expiresInDays: 3 });
  });

  it('a member sees the members but no roles, invites or delete', async () => {
    server();
    const dialog = await openTeam('t2');
    expect(await dialog.findByText('Beto')).toBeTruthy();
    expect(dialog.queryByRole('combobox')).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Crear invitación' })).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Borrar espacio' })).toBeNull();
  });

  it('leaving asks first, then shows every document again', async () => {
    const calls = server(({ url }) => (calls.some((c) => c.url === '/api/cloud/teams/t2/leave') && url === '/api/cloud/teams' ? json([ACME]) : undefined));
    const user = userEvent.setup();
    const dialog = await openTeam('t2');
    await user.click(dialog.getByRole('button', { name: 'Salir del espacio' }));
    expect(calls.some((c) => c.url.endsWith('/leave'))).toBe(false);
    await user.click(dialog.getByRole('button', { name: 'Sí, salir' }));
    await waitFor(() => expect(useCloud.getState().space).toBeNull());
    expect(calls.some((c) => c.url === '/api/cloud/teams/t2/leave' && c.method === 'POST')).toBe(true);
    expect(useCloud.getState().teams).toEqual([ACME]);
  });
});

describe('invite links', () => {
  it('#/t/<token> joins the team and shows its documents', async () => {
    const calls = server(({ url, method }) => (url === '/api/cloud/invites/tok/join' && method === 'POST' ? json(OTRO) : undefined));
    useCloud.setState({ user: undefined, teams: [] });
    history.replaceState(null, '', '/#/t/tok');
    render(<CloudApp workbench={<p>lienzo</p>} />);
    await waitFor(() => expect(location.hash).toBe('#/'));
    expect(calls.some((c) => c.url === '/api/cloud/invites/tok/join')).toBe(true);
    expect(useCloud.getState().space).toBe('t2');
    await waitFor(() => expect(useUi.getState().toast).toBe('Te uniste a «Otro»'));
  });

  it('a guest is told to sign in with Google', async () => {
    const calls = server(({ url }) => (url === '/api/cloud/me' ? json({ id: 'g1', name: 'Gus', kind: 'guest' }) : undefined));
    useCloud.setState({ user: undefined, teams: [] });
    history.replaceState(null, '', '/#/t/tok');
    render(<CloudApp workbench={<p>lienzo</p>} />);
    expect(await screen.findByText('No se pudo entrar al espacio: Entra con Google para unirte a un espacio.')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/join'))).toBe(false);
  });
});
