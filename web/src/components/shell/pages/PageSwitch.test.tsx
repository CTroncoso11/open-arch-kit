// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { pagesOf } from 'oak-format/engine/model/pages.js';
import { panelDataUrl, resetPanelDataCache } from '../../../api/client';
import { currentDoc, currentFileDoc, useDoc } from '../../../store/doc';
import { codecFor, loadCodecs } from '../../../spec/codec';
import { useWorkspace } from '../../../store/workspace';
import { EMPTY_VOCAB, json, liveFile, setupDom, stubFetch, type FetchCall } from '../../../test/setup-dom';
import { usePopups } from '../../../store/popup';
import { useUi } from '../../../store/ui';
import { NoticeSlot } from '../isles/places';
import { PagesPill } from '../isles/PagesPill';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
const DOC: JsonObject = {
  type: 'pages',
  title: 'Plataforma',
  pages: [
    { id: 'uno', name: 'Uno', diagram: FLOW },
    { id: 'dos', name: 'Dos', diagram: { type: 'mindmap', root: { label: 'Idea' } } },
    { id: 'tres', name: 'Tres', diagram: { file: 'otro.oak' } },
  ],
};

let calls: FetchCall[] = [];

beforeEach(() => {
  act(() => usePopups.getState().show(undefined));
  useUi.setState({ viewport: 1440, viewportHeight: 900 });
  resetPanelDataCache();
  calls = stubFetch(({ url }) => (url === panelDataUrl('starters/es/gantt.json') ? json({ type: 'gantt', sections: [] }) : new Response('inesperado', { status: 500 })));
  useWorkspace.setState({ files: [liveFile('docs/plataforma.json', 'pages', 'json')], current: 'docs/plataforma.json', vocab: EMPTY_VOCAB });
  useDoc.setState({ file: 'docs/plataforma.json', text: `${JSON.stringify(DOC, null, 2)}\n`, saved: '', past: [], future: [], autosave: false, page: undefined });
});

const names = (): string[] => pagesOf(currentFileDoc() ?? {}).map((p) => p.name);
const switcher = (): HTMLElement => screen.getByRole('button', { expanded: false });
const list = (): HTMLElement => screen.getByRole('dialog', { name: 'Páginas del documento' });
const row = (name: string): HTMLElement => {
  const found = [...list().querySelectorAll<HTMLElement>('[data-page]')].find((el) => el.textContent?.includes(name));
  if (!found) throw new Error(`no row for ${name}`);
  return found;
};
const rowNames = (): (string | null | undefined)[] => [...list().querySelectorAll('[data-page]')].map((el) => el.children[1]?.textContent);

const show = (): void => {
  render(
    <>
      <NoticeSlot />
      <PagesPill />
    </>,
  );
};
const openList = async (): Promise<void> => {
  show();
  await userEvent.click(switcher());
};

const openMany = (count: number): void => {
  const pages = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: i === 11 ? 'Facturación' : `Vista ${i + 1}`, diagram: i === 4 ? { type: 'gantt', sections: [] } : FLOW }));
  useDoc.setState({ text: JSON.stringify({ type: 'pages', pages }), page: undefined });
};

describe('PageSwitch', () => {
  it('says where you are, and goes to the page before and after', async () => {
    show();
    expect(switcher().textContent).toBe('Uno1/3');
    const previous = screen.getByRole<HTMLButtonElement>('button', { name: 'Página anterior' });
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Página siguiente' });
    expect(previous.disabled).toBe(true);
    await userEvent.click(next);
    expect(useDoc.getState().page).toBe('dos');
    expect(currentDoc()?.type).toBe('mindmap');
    await userEvent.click(next);
    expect(next.disabled).toBe(true);
    expect(currentDoc()).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Abrir archivo' })).toBeTruthy();
    await userEvent.click(previous);
    expect(useDoc.getState().page).toBe('dos');
  });

  it('on a phone leaves the name; adding is in the list', async () => {
    useUi.setState({ viewport: 390 });
    show();
    expect(screen.queryByRole('button', { name: 'Página siguiente' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Agregar página' })).toBeNull();
    await userEvent.click(switcher());
    expect(within(list()).getByRole('button', { name: 'Agregar página' })).toBeTruthy();
  });

  it.each(['docs/one.json', 'docs/one.oak'])('adds a page to a diagram that has only one (%s), and undo takes it away', async (file) => {
    await loadCodecs();
    const user = userEvent.setup();
    const text = codecFor(file).serialize(FLOW) ?? '';
    useDoc.setState({ file, text, page: undefined });
    show();
    expect(switcher().textContent).toBe('Página 1');
    await user.click(screen.getByRole('button', { name: 'Agregar página' }));
    expect(screen.getByLabelText('Nombre').getAttribute('placeholder')).toBe('Página 2');
    await user.click(screen.getByRole('radio', { name: 'Gantt' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Agregar página' }));
    await waitFor(() => expect(names()).toEqual(['Página 1', 'Página 2']));
    expect(currentDoc()?.type).toBe('gantt');
    await user.click(screen.getByRole('button', { name: 'Página anterior' }));
    expect(currentDoc()).toEqual(FLOW);
    act(() => useDoc.getState().undo());
    expect(useDoc.getState().text).toBe(text);
  });

  it('edits on the canvas change only the active page, and undo works across pages', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    act(() => void useDoc.getState().edit((d) => ({ ...d, title: 'Mapa' })));
    await userEvent.click(screen.getByRole('button', { name: 'Página anterior' }));
    act(() => void useDoc.getState().edit((d) => ({ ...d, title: 'Flujo' })));
    const pages = (currentFileDoc()?.pages ?? []) as JsonObject[];
    expect(pages.map((p) => (p.diagram as JsonObject).title)).toEqual(['Flujo', 'Mapa', undefined]);
    act(() => {
      useDoc.getState().undo();
      useDoc.getState().undo();
    });
    expect(currentFileDoc()).toEqual(DOC);
  });
});

describe('PageList', () => {
  it('has every page with its number and type, and goes to the one chosen', async () => {
    await openList();
    expect([...list().querySelectorAll('[data-page]')].map((el) => el.textContent)).toEqual(['1Unoflujo', '2Dosmapa mental', '3Tresotro.oak']);
    expect(row('Uno').getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(row('Uno'));
    expect(within(list()).queryByRole('textbox')).toBeNull();
    await userEvent.click(row('Dos'));
    expect(useDoc.getState().page).toBe('dos');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(switcher());
  });

  it('walks with the arrows and closes with Escape', async () => {
    await openList();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');
    expect(useDoc.getState().page).toBe('dos');
    await userEvent.click(switcher());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('with many pages finds one by name without accents, by type or by number', async () => {
    openMany(30);
    await openList();
    const field = within(list()).getByRole('textbox', { name: 'Buscar página' });
    expect(document.activeElement).toBe(field);
    await userEvent.type(field, 'gantt');
    expect(rowNames()).toEqual(['Vista 5']);
    await userEvent.clear(field);
    await userEvent.type(field, '12');
    expect(rowNames()).toEqual(['Facturación']);
    await userEvent.clear(field);
    await userEvent.type(field, 'zzz');
    expect(within(list()).getByText('Ninguna página coincide con «zzz».')).toBeTruthy();
    await userEvent.clear(field);
    await userEvent.type(field, 'facturacion{Enter}');
    expect(useDoc.getState().page).toBe('p12');
    expect(switcher().textContent).toBe('Facturación12/30');
  });

  it('renames with the button or F2, starting with the old name selected; Escape leaves it as it was, with the list open', async () => {
    const user = userEvent.setup();
    await openList();
    await user.click(screen.getByRole('button', { name: 'Cambiar nombre de Dos' }));
    await user.keyboard('Ideas{Enter}');
    expect(names()).toEqual(['Uno', 'Ideas', 'Tres']);
    expect(document.activeElement).toBe(row('Ideas'));
    await user.keyboard('{F2}Otra{Escape}');
    expect(names()).toEqual(['Uno', 'Ideas', 'Tres']);
    expect(document.activeElement).toBe(row('Ideas'));
  });

  it('deletes after confirming', async () => {
    const user = userEvent.setup();
    await openList();
    await user.click(screen.getByRole('button', { name: 'Eliminar página Dos' }));
    const dialog = screen.getByRole('heading', { name: '¿Eliminar la página «Dos»?', hidden: true }).closest('dialog');
    if (!dialog) throw new Error('no dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar', hidden: true }));
    expect(names()).toEqual(['Uno', 'Tres']);
  });

  it('reorders with Alt and the arrows, and the focus goes with the page', async () => {
    await openList();
    act(() => row('Tres').focus());
    await userEvent.keyboard('{Alt>}{ArrowUp}{ArrowUp}{ArrowUp}{/Alt}');
    expect(names()).toEqual(['Tres', 'Uno', 'Dos']);
    expect(document.activeElement).toBe(row('Tres'));
    expect(screen.getByText('Tres ahora es la página 1')).toBeTruthy();
  });

  it('reorders by dragging the handle', async () => {
    await openList();
    [...list().querySelectorAll('li')].forEach((li, i) => (li.getBoundingClientRect = () => new DOMRect(0, i * 40, 300, 40)));
    const handle = list().querySelector<HTMLElement>('[data-handle="2"]');
    if (!handle) throw new Error('no handle');
    handle.setPointerCapture = () => undefined;
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 100 });
    fireEvent.pointerMove(document, { pointerId: 1, clientY: 5 });
    fireEvent.pointerUp(document, { pointerId: 1, clientY: 5 });
    expect(names()).toEqual(['Tres', 'Uno', 'Dos']);
  });

  it('who cannot change the document can only go from one to another', async () => {
    useDoc.setState({ access: 'view' });
    await openList();
    expect(rowNames()).toEqual(['Uno', 'Dos', 'Tres']);
    expect(within(list()).getAllByRole('button')).toHaveLength(3);
    await userEvent.keyboard('{F2}');
    expect(screen.queryByRole('textbox')).toBeNull();
    act(() => useDoc.setState({ access: 'edit' }));
  });

  it('adds a page from the starter of the chosen type and opens it', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Agregar página' }));
    const dialog = screen.getByRole('heading', { name: 'Nueva página', hidden: true }).closest('dialog');
    if (!dialog) throw new Error('no dialog');
    const d = within(dialog);
    expect(d.queryByRole('radio', { name: 'Presentación', hidden: true })).toBeNull();
    await user.click(d.getByRole('radio', { name: 'Gantt', hidden: true }));
    await user.click(d.getByRole('button', { name: 'Agregar página', hidden: true }));
    await waitFor(() => expect(names()).toEqual(['Uno', 'Dos', 'Tres', 'Página 4']));
    expect(calls.some((c) => c.url === panelDataUrl('starters/es/gantt.json'))).toBe(true);
    expect(currentDoc()).toEqual({ type: 'gantt', sections: [] });
  });
});
