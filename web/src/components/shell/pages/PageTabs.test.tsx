// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { pagesOf } from 'oak-format/engine/model/pages.js';
import { panelDataUrl, resetPanelDataCache } from '../../../api/client';
import { currentDoc, currentFileDoc, useDoc } from '../../../store/doc';
import { codecFor, loadCodecs } from '../../../spec/codec';
import { useWorkspace } from '../../../store/workspace';
import { EMPTY_VOCAB, json, liveFile, setupDom, stubFetch, type FetchCall } from '../../../test/setup-dom';
import { PageTabs } from './PageTabs';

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
  resetPanelDataCache();
  calls = stubFetch(({ url }) => (url === panelDataUrl('starters/es/gantt.json') ? json({ type: 'gantt', sections: [] }) : new Response('inesperado', { status: 500 })));
  useWorkspace.setState({ files: [liveFile('docs/plataforma.json', 'pages', 'json')], current: 'docs/plataforma.json', vocab: EMPTY_VOCAB });
  useDoc.setState({ file: 'docs/plataforma.json', text: `${JSON.stringify(DOC, null, 2)}\n`, saved: '', past: [], future: [], autosave: false, page: undefined });
});

const names = (): string[] => pagesOf(currentFileDoc() ?? {}).map((p) => p.name);
const tab = (name: string): HTMLElement => screen.getByRole('tab', { name: new RegExp(`^${name}`) });

describe('PageTabs', () => {
  it('lists the pages and switches the canvas to the clicked one', async () => {
    render(<PageTabs />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Uno', 'Dos', 'Tres']);
    expect(tab('Uno').getAttribute('aria-selected')).toBe('true');
    expect(currentDoc()).toEqual(FLOW);
    await userEvent.click(tab('Dos'));
    expect(useDoc.getState().page).toBe('dos');
    expect(currentDoc()?.type).toBe('mindmap');
    await userEvent.click(tab('Tres'));
    expect(currentDoc()).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Abrir archivo' })).toBeTruthy();
  });

  it.each(['docs/one.json', 'docs/one.oak'])('adds a page to a diagram that has only one (%s), and undo takes it away', async (file) => {
    await loadCodecs();
    const user = userEvent.setup();
    const text = codecFor(file).serialize(FLOW) ?? '';
    useDoc.setState({ file, text, page: undefined });
    render(<PageTabs />);
    await user.click(screen.getByRole('button', { name: 'Agregar página' }));
    expect(screen.getByLabelText('Nombre').getAttribute('placeholder')).toBe('Página 2');
    await user.click(screen.getByRole('radio', { name: 'Gantt' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Agregar página' }));
    await waitFor(() => expect(names()).toEqual(['Página 1', 'Página 2']));
    expect(currentDoc()?.type).toBe('gantt');
    await user.click(tab('Página 1'));
    expect(currentDoc()).toEqual(FLOW);
    useDoc.getState().undo();
    expect(useDoc.getState().text).toBe(text);
  });

  it('edits on the canvas change only the active page, and undo works across pages', async () => {
    render(<PageTabs />);
    await userEvent.click(tab('Dos'));
    useDoc.getState().edit((d) => ({ ...d, title: 'Mapa' }));
    await userEvent.click(tab('Uno'));
    useDoc.getState().edit((d) => ({ ...d, title: 'Flujo' }));
    const pages = (currentFileDoc()?.pages ?? []) as JsonObject[];
    expect(pages.map((p) => (p.diagram as JsonObject).title)).toEqual(['Flujo', 'Mapa', undefined]);
    useDoc.getState().undo();
    useDoc.getState().undo();
    expect(currentFileDoc()).toEqual(DOC);
  });

  it('renames with a double-click', async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.dblClick(tab('Dos'));
    const input = screen.getByRole('textbox', { name: 'Nombre de la página Dos' });
    await user.clear(input);
    await user.type(input, 'Ideas{Enter}');
    expect(names()).toEqual(['Uno', 'Ideas', 'Tres']);
  });

  it('the rename field starts with the old name selected, so typing replaces it', async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.dblClick(tab('Dos'));
    await user.keyboard('Ideas{Enter}');
    expect(names()).toEqual(['Uno', 'Ideas', 'Tres']);
  });

  it('deletes after confirming', async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.click(screen.getByRole('button', { name: 'Eliminar página Dos' }));
    const dialog = screen.getByRole('heading', { name: '¿Eliminar la página «Dos»?', hidden: true }).closest('dialog');
    if (!dialog) throw new Error('sin diálogo');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar', hidden: true }));
    expect(names()).toEqual(['Uno', 'Tres']);
  });

  it('reorders by dragging a tab onto another', () => {
    render(<PageTabs />);
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
      get types() {
        return [...data.keys()];
      },
      effectAllowed: 'none',
    };
    const box = (name: string): HTMLElement => {
      const el = tab(name).parentElement;
      if (!el) throw new Error(name);
      return el;
    };
    fireEvent.dragStart(box('Tres'), { dataTransfer });
    fireEvent.dragOver(box('Uno'), { dataTransfer });
    fireEvent.drop(box('Uno'), { dataTransfer });
    expect(names()).toEqual(['Tres', 'Uno', 'Dos']);
  });

  it('adds a page from the starter of the chosen type and opens it', async () => {
    const user = userEvent.setup();
    render(<PageTabs />);
    await user.click(screen.getByRole('button', { name: 'Agregar página' }));
    const dialog = screen.getByRole('heading', { name: 'Nueva página', hidden: true }).closest('dialog');
    if (!dialog) throw new Error('sin diálogo');
    const d = within(dialog);
    expect(d.queryByRole('radio', { name: 'Presentación', hidden: true })).toBeNull();
    await user.click(d.getByRole('radio', { name: 'Gantt', hidden: true }));
    await user.click(d.getByRole('button', { name: 'Agregar página', hidden: true }));
    await waitFor(() => expect(names()).toEqual(['Uno', 'Dos', 'Tres', 'Página 4']));
    expect(calls.some((c) => c.url === panelDataUrl('starters/es/gantt.json'))).toBe(true);
    expect(currentDoc()).toEqual({ type: 'gantt', sections: [] });
  });
});
