// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Version } from '../../api/cloud';
import { ApiError } from '../../api/client';
import { DrawingError } from '../../drawing/client';
import { attachCollab, detachCollab, useDoc, type CollabLink } from '../../store/doc';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { PreviewMeta } from '../../api/schemas';
import { json, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { VERSIONS_PAGE } from '../../../../src/cloud-api.ts';
import { stopComparison } from '../canvas/version-diff';
import { NoticeSlot } from '../shell/isles/places';
import { useCloudDialog } from './doc-actions';
import { byDay, changesSince, contentSummary, dayLabel } from './versions/content';
import { VersionsPanel } from './VersionsPanel';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined }>>(),
);

vi.mock('../../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

setupDom();

beforeEach(() => {
  previewMock.mockReset();
  previewMock.mockResolvedValue({ html: '<svg data-oak></svg>', meta: undefined });
});

const VERSIONS: Version[] = [
  { id: 'v2', name: 'Antes de la revisión', auto: false, createdAt: '2026-12-17T10:00:00Z', author: 'Ana' },
  { id: 'v1', name: 'Automática 2026-12-17 09:00', auto: true, createdAt: '2026-12-17T09:00:00Z', author: null },
];
const CONTENT = { type: 'flow', title: 'Pedidos', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };

function server(): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === '/api/cloud/docs/d1/versions' && method === 'GET') return json(VERSIONS);
    if (url === '/api/cloud/docs/d1/versions' && method === 'POST') return json({ id: 'v3' }, 201);
    if (url === '/api/cloud/docs/d1/versions/v2') return json({ content: CONTENT });
    return new Response('inesperado', { status: 500 });
  });
}

describe('VersionsPanel', () => {
  it('lists named and automatic versions', async () => {
    server();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    const list = within(await screen.findByRole('group', { name: 'Lista de versiones' }));
    expect(list.getByText('Antes de la revisión')).toBeTruthy();
    expect(list.getByText('Automática')).toBeTruthy();
  });

  it('saves a named version', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.type(screen.getByLabelText('Nombre de la versión'), 'Entrega');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toEqual({ url: '/api/cloud/docs/d1/versions', method: 'POST', body: { name: 'Entrega' } }));
  });

  it('shows why the server refused to save, and keeps the name the person wrote', async () => {
    const reason = 'Este documento ya tiene 200 versiones guardadas, el máximo.';
    stubFetch(({ method }) => (method === 'POST' ? json({ error: reason }, 403) : json(VERSIONS)));
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.type(screen.getByLabelText('Nombre de la versión'), 'Entrega');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(reason));
    expect(screen.getByLabelText('Nombre de la versión')).toHaveProperty('value', 'Entrega');
  });

  it('warns which version a save replaces in a full document, and replaces it only after a yes', async () => {
    const replaces = [{ id: 'v0', name: 'La primera', createdAt: '2026-12-01T10:00:00Z' }];
    const calls = stubFetch(({ method, body }) => {
      if (method !== 'POST') return json(VERSIONS);
      return JSON.stringify(body).includes('v0') ? json({ id: 'v3' }, 201) : json({ error: 'Lleno', replaces }, 409);
    });
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    const saves = (): unknown[] => calls.filter((c) => c.method === 'POST').map((c) => c.body);
    await user.type(screen.getByLabelText('Nombre de la versión'), 'Entrega');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    const question = within(await screen.findByRole('group', { name: 'Confirmar reemplazo' }));
    expect(question.getByText(/se borra la más antigua, «La primera» \(1 de diciembre/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(question.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('group', { name: 'Confirmar reemplazo' })).toBeNull();
    expect(screen.getByLabelText('Nombre de la versión')).toHaveProperty('value', 'Entrega');
    expect(saves()).toEqual([{ name: 'Entrega' }]);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, reemplazar' }));
    expect(await screen.findByText('Versión guardada en lugar de la más antigua')).toBeTruthy();
    expect(saves().at(-1)).toEqual({ name: 'Entrega', replace: ['v0'] });
  });

  it('says that nothing changed instead of saying that it saved', async () => {
    stubFetch(({ method }) => (method === 'POST' ? json({ id: 'v2', same: 'Antes de la revisión' }, 201) : json(VERSIONS)));
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.type(screen.getByLabelText('Nombre de la versión'), 'Entrega');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Nada cambió desde «Antes de la revisión»: esa versión ya tiene lo mismo.')).toBeTruthy();
    expect(screen.queryByText('Versión guardada')).toBeNull();
  });

  it('deletes a version only after confirming, and only offers it where the server allows it', async () => {
    const calls = stubFetch(({ url, method }) => {
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return url.endsWith('/versions') ? json(VERSIONS.map((v) => ({ ...v, removable: v.id === 'v2' }))) : json({ content: CONTENT });
    });
    const deleted = (): string[] => calls.filter((c) => c.method === 'DELETE').map((c) => c.url);
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.click(await screen.findByRole('button', { name: /^Automática/ }));
    await screen.findByRole('button', { name: 'Restaurar' });
    expect(screen.queryByRole('button', { name: /^Borrar/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: /^Antes de la revisión/ }));
    await user.click(await screen.findByRole('button', { name: 'Borrar la versión Antes de la revisión' }));
    expect(deleted()).toEqual([]);
    await user.click(within(screen.getByRole('group', { name: 'Confirmar borrado' })).getByRole('button', { name: 'Sí, borrar' }));
    expect(await screen.findByText('Versión borrada')).toBeTruthy();
    expect(screen.queryByText('Antes de la revisión')).toBeNull();
    expect(deleted()).toEqual(['/api/cloud/docs/d1/versions/v2']);
    expect(screen.getByRole('heading', { name: 'Automática' })).toBeTruthy();
  });

  it('reaches the versions older than the first page', async () => {
    const many = Array.from({ length: VERSIONS_PAGE }, (_, i): Version => ({ id: `n${i}`, name: `Nueva ${i}`, auto: false, createdAt: '2026-12-17T10:00:00Z', author: null }));
    stubFetch(({ url }) => json(url === `/api/cloud/docs/d1/versions?before=n${VERSIONS_PAGE - 1}` ? VERSIONS : many));
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.click(await screen.findByRole('button', { name: 'Ver más antiguas' }));
    expect(await screen.findByText('Antes de la revisión')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Nueva 0/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver más antiguas' })).toBeNull();
  });

  it('previews a version and, only after confirming, restores it as this tab\'s own edit (so it can be undone)', async () => {
    server();
    const pushed: unknown[] = [];
    const link: CollabLink = { access: 'edit', online: () => true, push: (doc) => pushed.push(doc), hold: () => undefined, undo: vi.fn(), redo: vi.fn() };
    attachCollab('d1.json', link);
    useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }, { id: 'c' }], edges: [] }), loading: false });
    const onClose = vi.fn();
    const user = userEvent.setup();
    try {
      render(<VersionsPanel open onClose={onClose} docId="d1" readOnly={false} />);
      await user.click(await screen.findByRole('button', { name: /Antes de la revisión/ }));
      expect(await screen.findByText('Flujo · Pedidos · 2 nodos · 1 conexión')).toBeTruthy();
      expect(screen.getByText('Desde esta versión: 1 agregado · 2 borrados')).toBeTruthy();

      await user.click(screen.getByRole('button', { name: 'Restaurar' }));
      const confirm = within(screen.getByRole('group', { name: 'Confirmar restauración' }));
      expect(pushed).toEqual([]);
      await user.click(confirm.getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByRole('group', { name: 'Confirmar restauración' })).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Restaurar' }));
      await user.click(screen.getByRole('button', { name: 'Sí, restaurar' }));
      expect(pushed).toEqual([CONTENT]);
      expect(JSON.parse(useDoc.getState().text)).toEqual(CONTENT);
      expect(onClose).toHaveBeenCalled();
    } finally {
      detachCollab();
    }
  });

  it('compares a version on the canvas: the panel closes, the diagram turns read-only and the differences are listed', async () => {
    server();
    useDoc.setState({ file: 'd1.json', text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }, { id: 'c' }], edges: [] }), access: 'edit', page: undefined, loading: false });
    const onClose = vi.fn();
    const user = userEvent.setup();
    try {
      render(
        <>
          <NoticeSlot />
          <VersionsPanel open onClose={onClose} docId="d1" readOnly />
        </>,
      );
      await user.click(await screen.findByRole('button', { name: /Antes de la revisión/ }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Comparar' })).toHaveProperty('disabled', false));
      await user.click(screen.getByRole('button', { name: 'Comparar' }));
      expect(onClose).toHaveBeenCalled();
      expect(previewMock).toHaveBeenCalledWith('version.json', JSON.stringify(CONTENT), undefined, undefined, 'thumbnail');
      const bar = within(screen.getByRole('region', { name: 'Comparación de versiones' }));
      expect(bar.getByText('Comparando con «Antes de la revisión»')).toBeTruthy();
      expect(bar.getByText('1 agregado · 2 borrados')).toBeTruthy();
      expect(useDoc.getState().access).toBe('view');
      await user.click(bar.getByRole('button', { name: 'Salir de la comparación' }));
      expect(screen.queryByRole('region', { name: 'Comparación de versiones' })).toBeNull();
      expect(useDoc.getState().access).toBe('edit');
    } finally {
      stopComparison();
    }
  });

  it('hides saving and restoring for read-only roles', async () => {
    server();
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly />);
    expect(screen.queryByLabelText('Nombre de la versión')).toBeNull();
    await user.click(await screen.findByRole('button', { name: /Antes de la revisión/ }));
    await screen.findByText(/Pedidos/, { selector: 'p' });
    expect(screen.queryByRole('button', { name: 'Restaurar' })).toBeNull();
  });

  it.each(['missing', 'unsupported'] as const)('shows the canvas notice when a version thumbnail fails with %s', async (reason) => {
    server();
    const message = reason === 'missing' ? panelTexts().preview.newVersion : panelTexts().preview.unsupported;
    previewMock.mockRejectedValue(new DrawingError(reason, message));
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.click(await screen.findByRole('button', { name: /Antes de la revisión/ }));
    expect(await screen.findByText(message)).toBeTruthy();
    if (reason === 'missing') expect(await screen.findByRole('button', { name: panelTexts().preview.reload })).toBeTruthy();
    else expect(screen.queryByRole('button', { name: panelTexts().preview.reload })).toBeNull();
  });

  it('keeps the placeholder when a version thumbnail fails for another reason', async () => {
    server();
    previewMock.mockRejectedValue(new ApiError(422, 'error'));
    const user = userEvent.setup();
    render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={false} />);
    await user.click(await screen.findByRole('button', { name: /Antes de la revisión/ }));
    expect(await screen.findByText('Flujo · Pedidos · 2 nodos · 1 conexión')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTitle('Vista previa: Antes de la revisión')).toBeNull());
    expect(screen.queryByRole('button', { name: panelTexts().preview.reload })).toBeNull();
  });
});

/** A phone: the panel has no width for the list beside the version. */
function onPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 639px)', media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
}

describe('VersionsPanel, the way around it', () => {
  const show = (readOnly = false): void => void render(<VersionsPanel open onClose={() => undefined} docId="d1" readOnly={readOnly} />);

  afterEach(() => vi.unstubAllGlobals());

  it('opens with the newest version beside the list, and the arrows move between the rows', async () => {
    const calls = server();
    const user = userEvent.setup();
    show();
    expect(await screen.findByRole('heading', { name: 'Antes de la revisión' })).toBeTruthy();
    const rows = within(screen.getByRole('group', { name: 'Lista de versiones' })).getAllByRole('button');
    expect(rows.map((row) => [row.getAttribute('aria-current'), row.tabIndex])).toEqual([['true', 0], [null, -1]]);
    rows[0]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[1]);
    await user.click(screen.getByRole('button', { name: /^Automática/ }));
    await user.click(screen.getByRole('button', { name: /^Antes de la revisión/ }));
    await screen.findByText(/Pedidos/, { selector: 'p' });
    expect(calls.filter(({ url }) => url.endsWith('/versions/v2'))).toHaveLength(1);
  });

  it('does not start in the name field, which would bring the keyboard of a phone', async () => {
    server();
    show();
    await screen.findByRole('group', { name: 'Lista de versiones' });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Versiones' }));
  });

  it('on a phone goes from the list to the version and back, also with Escape', async () => {
    onPhone();
    server();
    const user = userEvent.setup();
    show();
    const row = await screen.findByRole('button', { name: /^Antes de la revisión/ });
    expect(screen.queryByRole('region', { name: 'Vista previa de la versión' })).toBeNull();
    await user.click(row);
    expect(await screen.findByRole('region', { name: 'Vista previa de la versión' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Lista de versiones' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Antes de la revisión' }));
    await user.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Antes de la revisión/ }));

    await user.click(screen.getByRole('button', { name: /^Antes de la revisión/ }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(await screen.findByRole('group', { name: 'Lista de versiones' })).toBeTruthy();
  });

  it('says that it loads, then that there are none, and never the second one before', async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (answer = resolve)));
    show();
    expect(screen.getByText('Cargando versiones…')).toBeTruthy();
    expect(screen.queryByText('Todavía no hay versiones')).toBeNull();
    await waitFor(() => answer(json([])));
    expect(await screen.findByText('Todavía no hay versiones')).toBeTruthy();
    expect(screen.getByText(/Oak también guarda versiones solo/)).toBeTruthy();
  });

  it('asks again for the list after an error', async () => {
    let fails = true;
    stubFetch(({ url }) => (url.endsWith('/versions') ? (fails ? json({ error: 'No hay conexión.' }, 503) : json(VERSIONS)) : json({ content: CONTENT })));
    const user = userEvent.setup();
    show();
    await screen.findByRole('alert');
    fails = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('group', { name: 'Lista de versiones' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a version that holds what the diagram has now cannot be compared or restored, and says why', async () => {
    server();
    useDoc.setState({ file: 'd1.json', text: JSON.stringify(CONTENT), page: undefined, loading: false });
    show();
    expect(await screen.findByText('Es igual al diagrama de ahora.')).toBeTruthy();
    for (const name of ['Comparar', 'Restaurar']) expect(screen.getByRole('button', { name })).toHaveProperty('disabled', true);
  });

  it('goes back from the comparison to the version it came from', async () => {
    stubFetch(({ url }) => (url.endsWith('/versions') ? json(VERSIONS) : json({ content: CONTENT })));
    useDoc.setState({ file: 'd1.json', text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }), access: 'edit', page: undefined, loading: false });
    const user = userEvent.setup();
    const panel = (open: boolean) => (
      <>
        <NoticeSlot />
        <VersionsPanel open={open} onClose={() => undefined} docId="d1" readOnly={false} />
      </>
    );
    try {
      const { rerender } = render(panel(true));
      await user.click(await screen.findByRole('button', { name: /^Automática/ }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Comparar' })).toHaveProperty('disabled', false));
      await user.click(screen.getByRole('button', { name: 'Comparar' }));
      rerender(panel(false));
      await user.click(screen.getByRole('button', { name: 'Ver versiones' }));
      expect(useCloudDialog.getState().open).toBe('versions');
      expect(screen.queryByRole('region', { name: 'Comparación de versiones' })).toBeNull();
      rerender(panel(true));
      expect(await screen.findByRole('heading', { name: 'Automática' })).toBeTruthy();
    } finally {
      stopComparison();
      useCloudDialog.setState({ open: undefined });
    }
  });
});

describe('the days of the versions', () => {
  const now = new Date(2026, 11, 28, 15, 0);
  const at = (...date: [number, number, number, number]): string => new Date(...date).toISOString();

  it('names today and yesterday by the clock of the person, and the year only when it is another one', () => {
    expect(dayLabel(at(2026, 11, 28, 0), now)).toBe('Hoy');
    expect(dayLabel(at(2026, 11, 27, 23), now)).toBe('Ayer');
    expect(dayLabel(at(2026, 11, 17, 9), now)).toBe('17 de diciembre');
    expect(dayLabel(at(2025, 11, 17, 9), now)).toBe('17 de diciembre de 2025');
  });

  it('keeps the order inside each day', () => {
    const version = (id: string, createdAt: string): Version => ({ id, name: id, auto: false, createdAt });
    const days = byDay([version('c', at(2026, 11, 28, 9)), version('b', at(2026, 11, 28, 8)), version('a', at(2026, 11, 27, 8))], now);
    expect(days.map(({ label, versions }) => [label, versions.map(({ id }) => id)])).toEqual([['Hoy', ['c', 'b']], ['Ayer', ['a']]]);
  });
});

describe('changesSince', () => {
  it('counts what was added and removed by id, and by position for items without one', () => {
    expect(changesSince({ nodes: [{ id: 'a' }], edges: [] }, { nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], edges: [{ from: 'a', to: 'b' }] })).toBe('Desde esta versión: +2 nodos, +1 conexión');
    expect(changesSince({ nodes: [{ id: 'a' }] }, { nodes: [{ id: 'a' }] })).toBe('Desde esta versión no se agregaron ni quitaron elementos');
  });

  it('counts the elements whose style changed', () => {
    const doc = (weight: number): JsonObject => ({ type: 'flow', format: 2, styles: { '.critico': { order: 1, weight } }, nodes: [{ id: 'a', class: 'critico' }, { id: 'b' }], edges: [] });
    expect(changesSince(doc(2), doc(4))).toBe('Desde esta versión: 1 cambiado');
  });

  it('a class diagram counts what Comparar shows: added, removed and changed classes and relations', () => {
    const cls = (id: string, extra: JsonObject = {}): JsonObject => ({ id, label: id, ...extra });
    const v1: JsonObject = { type: 'class', classes: [cls('Customer'), cls('Invoice'), cls('Order')], relations: [{ from: 'Customer', to: 'Order', kind: 'association' }] };
    const now: JsonObject = { type: 'class', classes: [cls('Customer', { stereotype: 'entity' }), cls('Order'), cls('Shipment')], relations: [{ from: 'Customer', to: 'Order', kind: 'association' }] };
    expect(changesSince(v1, now)).toBe('Desde esta versión: 1 agregado · 1 borrado · 1 cambiado');
    expect(changesSince(now, now)).toBe('Sin cambios desde esta versión');
    const valued = (company: string): JsonObject => ({ ...now, format: 4, values: { company } });
    expect(changesSince(valued('Uno'), valued('Dos'))).toMatch(/company.*Uno.*Dos/);
    const moves: JsonObject = { ...now, animate: { steps: [{ label: 'hola' }] } };
    expect(changesSince(now, moves)).toBe('Desde esta versión: animación: 1 paso nuevo');
    expect(changesSince({ type: 'gantt', sections: [] }, { type: 'gantt', sections: [], animate: { steps: [{ label: 'hola' }] } })).toBe('Desde esta versión: animación: 1 paso nuevo');
  });
});

describe('contentSummary', () => {
  it('names the type and counts pages', () => {
    expect(contentSummary({ type: 'pages', pages: [{ id: 'p1' }] })).toBe('Páginas · 1 página');
    expect(contentSummary({})).toBe('Sin contenido reconocible');
  });
});
