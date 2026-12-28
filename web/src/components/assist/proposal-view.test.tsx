// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_USAGE } from '../../../../src/assist/chat.ts';
import type { PreviewMeta } from '../../api/schemas';
import { useAssist } from '../../store/assist';
import { attachCollab, detachCollab, receiveCollab, useDoc, type CollabLink } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { usePlayer } from '../canvas/player/store';
import { startComparison, stopComparison, useVersionDiff } from '../canvas/version-diff';
import { NoticeSlot } from '../shell/isles/places';
import { AssistPreview } from './AssistPreview';
import { ProposalBar } from './ProposalBar';
import { applyEntry, closeView, seeEntry, showPage, showSide, useProposalView } from './proposal-view';

setupDom();

const worker = vi.hoisted(() => ({
  preview: vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: string) => Promise<{ html: string; meta: PreviewMeta | undefined; problems: [] }>>(),
  validate: vi.fn<(text: string) => Promise<string[]>>(),
}));
vi.mock('../../drawing/index', () => ({ drawing: { ...worker, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

const write = (doc: JsonObject): string => `${JSON.stringify(doc, null, 2)}\n`;
const flow = (...ids: string[]): JsonObject => ({ type: 'flow', nodes: ids.map((id) => ({ id, label: id.toUpperCase() })), edges: [] });
const pages = (...all: [string, JsonObject][]): string => write({ type: 'pages', pages: all.map(([id, diagram]) => ({ id, name: `Hoja ${id}`, diagram })) });

const BEFORE = write(flow('a', 'b'));
const AFTER = write(flow('a', 'c'));
const SEQUENCE = write({ type: 'sequence', participants: [{ id: 'x', label: 'Equis' }], steps: [] });
const [DESKTOP, PHONE] = [1280, 390];

const stateNow = () => ({ view: useProposalView.getState().view, text: useDoc.getState().text, comparing: useDoc.getState().comparing, instead: usePreview.getState().instead });

function ready(after = AFTER, before = BEFORE, file = 'd.json'): void {
  useDoc.setState({ file, text: before, saved: before, past: [], future: [], page: undefined, loading: false, autosave: false, access: 'edit' });
  const result = { text: after, summary: 'Listo.', changed: true, errors: [], end: 'done' as const, usage: NO_USAGE };
  useAssist.setState({ open: true, history: [{ id: 7, dir: '', file, prompt: 'Cambia eso', images: [], selection: [], status: 'ready', before, steps: [], said: '', usage: NO_USAGE, model: 'm', result, error: undefined, appliedText: undefined }] });
}

const see = (): Promise<void> => act(() => seeEntry(7));
const showBar = (): void => {
  render(
    <>
      <NoticeSlot />
      <ProposalBar />
    </>,
  );
};
const bar = () => within(screen.getByRole('region', { name: 'Vista de la propuesta' }));

beforeEach(() => {
  worker.preview.mockReset().mockResolvedValue({ html: '<svg data-oak="flow"></svg>', meta: undefined, problems: [] });
  worker.validate.mockReset().mockResolvedValue([]);
  useUi.setState({ viewport: DESKTOP });
  ready();
});

afterEach(() => {
  act(() => {
    closeView();
    stopComparison();
    detachCollab();
  });
});

describe('seeing a proposal on the canvas', () => {
  it('draws the result and leaves the document as it is, which nobody can change meanwhile', async () => {
    await see();
    expect(stateNow()).toMatchObject({ text: BEFORE, comparing: true, instead: { text: AFTER }, view: { side: 'after', fits: true } });
    expect(useVersionDiff.getState().comparison).toMatchObject({ drawn: true, diff: { added: 1, removed: 1 } });
    act(() => useDoc.getState().setText('{}'));
    expect(useDoc.getState().text).toBe(BEFORE);
    expect(useDoc.getState().past).toEqual([]);
  });

  it('goes from one side to the other, and closes without a trace', async () => {
    await see();
    act(() => showSide('before'));
    expect(stateNow()).toMatchObject({ instead: undefined, comparing: true, view: { side: 'before' } });
    act(() => showSide('after'));
    expect(stateNow().instead?.text).toBe(AFTER);
    act(closeView);
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: false, text: BEFORE });
    expect(useVersionDiff.getState().comparison).toBeUndefined();
    expect(useAssist.getState().history[0]?.status).toBe('ready');
  });

  it('applies what is seen as one step to undo', async () => {
    await see();
    await act(async () => applyEntry(7));
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: false, text: AFTER });
    expect(useAssist.getState().history[0]?.status).toBe('applied');
    act(() => useDoc.getState().undo());
    expect(useDoc.getState().text).toBe(BEFORE);
  });

  it('compares the two whole drawings of another type', async () => {
    ready(SEQUENCE);
    await see();
    expect(useVersionDiff.getState().comparison?.drawn).toBe(false);
    showBar();
    expect(bar().getByText('Es otro tipo de diagrama. Compara con Antes y Después.')).toBeTruthy();
    await userEvent.click(bar().getByRole('radio', { name: 'Antes' }));
    expect(stateNow()).toMatchObject({ instead: undefined, view: { side: 'before' } });
  });

  it('ends when the proposal is not there any more, another file opens or another comparison starts', async () => {
    await see();
    act(() => useAssist.setState({ history: [] }));
    expect(stateNow()).toMatchObject({ view: undefined, comparing: false });
    ready();
    await see();
    act(() => useDoc.setState({ file: 'otro.json', text: BEFORE }));
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: false });
    ready();
    await see();
    act(() => startComparison('Entrega', flow('a'), ''));
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: true });
    expect(useVersionDiff.getState().comparison?.name).toBe('Entrega');
  });

  it('chooses nothing of a drawing that is not the document, and goes back to the document to play it', async () => {
    await see();
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    expect(useSelection.getState().selection.kind).toBe('none');
    act(() => usePlayer.getState().play('walkthrough'));
    expect(stateNow().view?.side).toBe('before');
    act(() => usePlayer.getState().close());
  });

  it('shows nothing of a proposal with errors', async () => {
    const [entry] = useAssist.getState().history;
    if (!entry?.result) throw new Error('no entry');
    useAssist.setState({ history: [{ ...entry, result: { ...entry.result, errors: [{ line: 1, col: 1, endCol: 2, message: 'mal', path: '' }] } }] });
    await see();
    expect(stateNow()).toMatchObject({ view: undefined, comparing: false });
  });
});

describe('in a shared document', () => {
  const push = vi.fn<CollabLink['push']>();
  const share = (): void => {
    push.mockClear();
    attachCollab('d.json', { access: 'edit', online: () => true, push, hold: () => undefined, undo: () => undefined, redo: () => undefined });
    receiveCollab(flow('a', 'b'));
    const { text } = useDoc.getState();
    useAssist.setState((s) => ({ history: s.history.map((e) => ({ ...e, before: text })) }));
  };

  it('sends nothing to the others until it is applied', async () => {
    share();
    await see();
    act(() => showSide('before'));
    act(() => showSide('after'));
    expect(push).not.toHaveBeenCalled();
    await act(async () => applyEntry(7));
    expect(push).toHaveBeenCalled();
  });

  it('goes on with what another person changes', async () => {
    share();
    await see();
    act(() => receiveCollab(flow('a', 'b', 'ajeno')));
    await waitFor(() => expect(stateNow().instead?.text).toContain('ajeno'));
    expect(stateNow()).toMatchObject({ comparing: true, view: { side: 'after', fits: true } });
    expect(stateNow().instead?.text).toContain('"C"');
    expect(useVersionDiff.getState().comparison?.diff).toMatchObject({ added: 1, removed: 1 });
  });

  it('keeps the view and does not let apply when the change does not fit any more', async () => {
    share();
    await see();
    showBar();
    worker.validate.mockResolvedValue(['no se puede dibujar']);
    act(() => receiveCollab(flow('a', 'b', 'ajeno')));
    await waitFor(() => expect(stateNow().view?.fits).toBe(false));
    expect(bar().getByRole('alert').textContent).toContain('ya no encaja');
    expect(bar().getByRole('button', { name: 'Aplicar' })).toHaveProperty('disabled', true);
  });

  it('tells it in the assistant too, which does not offer to apply it', async () => {
    share();
    await see();
    worker.validate.mockResolvedValue(['no se puede dibujar']);
    act(() => receiveCollab(flow('a', 'b', 'ajeno')));
    await waitFor(() => expect(stateNow().view?.fits).toBe(false));
    const [entry] = useAssist.getState().history;
    if (!entry) throw new Error('no entry');
    render(<AssistPreview entry={entry} />);
    expect(screen.getByRole('button', { name: 'Aplicar' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('alert').textContent).toContain('ya no encaja');
    expect(screen.queryByText(/se suma a lo nuevo/)).toBeNull();
  });

  const applyOnTop = async (): Promise<void> => {
    act(() => receiveCollab(flow('a', 'b', 'ajeno')));
    await waitFor(() => expect(stateNow().instead?.text).toContain('ajeno'));
    await act(async () => applyEntry(7));
  };

  it('says on a phone that it is applied, once it is on top of what another person did', async () => {
    useUi.setState({ viewport: PHONE });
    share();
    await see();
    await applyOnTop();
    expect(useAssist.getState().history[0]?.status).toBe('applied');
    expect(useUi.getState()).toMatchObject({ toast: 'Aplicado', toastAction: { label: 'Deshacer' } });
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: false });
  });

  it('gives the document and the assistant back when it could not be applied', async () => {
    share();
    await see();
    act(() => receiveCollab(flow('a', 'b', 'ajeno')));
    await waitFor(() => expect(stateNow().instead?.text).toContain('ajeno'));
    worker.validate.mockResolvedValue(['no se puede dibujar']);
    await act(async () => applyEntry(7));
    expect(useUi.getState().toast).toContain('ya no encaja');
    expect(useAssist.getState()).toMatchObject({ open: true, history: [{ status: 'ready' }] });
    expect(stateNow()).toMatchObject({ view: undefined, instead: undefined, comparing: false });
  });
});

describe('the pages', () => {
  const was = pages(['p1', flow('a')], ['p2', flow('b')], ['p3', flow('z')]);
  const now = pages(['p1', flow('a')], ['p2', flow('b', 'c')], ['p4', flow('n')]);

  it('goes to the one that changes and comes back to where the person was', async () => {
    ready(now, was);
    await see();
    expect(useDoc.getState().page).toBe('p2');
    expect(stateNow().instead).toEqual({ text: now, page: 'p2' });
    act(closeView);
    expect(useDoc.getState().page).toBeUndefined();
  });

  it('follows the person to another one, and stays there', async () => {
    ready(now, was);
    await see();
    act(() => useDoc.getState().setPage('p3'));
    expect(stateNow().view).toMatchObject({ page: 'p3', side: 'before' });
    act(closeView);
    expect(useDoc.getState().page).toBe('p3');
  });

  it('shows a page that is only in the proposal, and opens it when it is applied', async () => {
    ready(now, was);
    await see();
    showBar();
    await userEvent.click(bar().getByRole('button', { name: /Hoja p4/ }));
    expect(stateNow().instead?.page).toBe('p4');
    expect(bar().getByText('Es una página nueva.')).toBeTruthy();
    expect(bar().queryByRole('radio', { name: 'Antes' })).toBeNull();
    act(() => showPage('p3'));
    expect(bar().getByText('Esta página se va.')).toBeTruthy();
    act(() => showPage('p4'));
    await userEvent.click(bar().getByRole('button', { name: 'Aplicar' }));
    expect(useDoc.getState()).toMatchObject({ text: now, page: 'p4' });
  });

  it('opens the page that is only in the proposal also when someone changed another one meanwhile', async () => {
    ready(now, was);
    await see();
    act(() => useDoc.setState({ text: pages(['p1', flow('a', 'ajeno')], ['p2', flow('b')], ['p3', flow('z')]) }));
    await waitFor(() => expect(stateNow().instead?.text).toContain('ajeno'));
    act(() => showPage('p4'));
    await act(async () => applyEntry(7));
    expect(useDoc.getState().text).toContain('ajeno');
    expect(useDoc.getState()).toMatchObject({ page: 'p4' });
  });
});

describe('the bar', () => {
  it('counts the changes, lists them and says that nothing changed yet', async () => {
    await see();
    showBar();
    const legend = bar().getByRole('list', { name: 'Colores de los cambios' });
    expect(legend.textContent).toBe('1 nueva1 se va');
    expect(bar().getByText('Nada cambia hasta que apliques.')).toBeTruthy();
    await userEvent.click(bar().getByRole('button', { name: 'Lista' }));
    act(() => showSide('before'));
    await userEvent.click(bar().getByRole('button', { name: /C.*elemento/ }));
    expect(stateNow().view?.side).toBe('after');
    expect(useVersionDiff.getState().focus).toBeDefined();
  });

  const shape = { id: 's1', kind: 'rect', x: 10, y: 0, width: 5, height: 5, text: 'Foto' };
  it.each<[string, JsonObject, string]>([
    ['a free shape', { shapes: [shape] }, '1 nueva'],
    ['the animation', { animate: { steps: [{ ids: ['a'] }] } }, 'Las piezas son las mismas. Cambia la animación.'],
    ['what has no mark', { title: 'Otro título' }, 'Cambian datos o ajustes que no se marcan. Compara con Antes y Después.'],
  ])('never says that nothing changed when it is %s', async (_name, more, words) => {
    ready(write({ ...flow('a', 'b'), ...more }));
    await see();
    showBar();
    expect(bar().getByText(words)).toBeTruthy();
    expect(bar().queryByText('Las piezas son las mismas.')).toBeNull();
  });

  it('closes with Escape, unless something else took it', async () => {
    await see();
    showBar();
    const taken = (e: KeyboardEvent): void => e.preventDefault();
    document.body.addEventListener('keydown', taken);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.body.removeEventListener('keydown', taken);
    expect(stateNow().view).toBeDefined();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(stateNow()).toMatchObject({ view: undefined, comparing: false });
    expect(screen.queryByRole('region', { name: 'Vista de la propuesta' })).toBeNull();
  });

  it('puts the proposal aside', async () => {
    await see();
    showBar();
    await userEvent.click(bar().getByRole('button', { name: 'Descartar' }));
    expect(stateNow()).toMatchObject({ view: undefined, text: BEFORE, comparing: false });
    expect(useAssist.getState().history[0]?.status).toBe('discarded');
  });
});

describe('the assistant', () => {
  it.each([DESKTOP, PHONE])('gets out of the way and comes back at the end (%i px)', async (viewport) => {
    useUi.setState({ viewport });
    await see();
    expect(useAssist.getState().open).toBe(false);
    act(closeView);
    expect(useAssist.getState().open).toBe(true);
  });

  it('does not cover on a phone what was applied, which can be undone from the notice', async () => {
    useUi.setState({ viewport: PHONE });
    await see();
    await act(async () => applyEntry(7));
    expect(useAssist.getState().open).toBe(false);
    act(() => useUi.getState().toastAction?.run());
    expect(useDoc.getState().text).toBe(BEFORE);
  });

  it('says that it could not undo when something changed after it, and does not call it not applied', async () => {
    useUi.setState({ viewport: PHONE });
    await see();
    await act(async () => applyEntry(7));
    const undo = useUi.getState().toastAction;
    const mine = write(flow('a', 'c', 'mine'));
    act(() => useDoc.getState().setText(mine, 'push'));
    act(() => undo?.run());
    expect(useDoc.getState().text).toBe(mine);
    expect(useAssist.getState().history[0]?.status).toBe('applied');
    expect(useUi.getState()).toMatchObject({ toastTone: 'bad', toast: expect.stringContaining('No se deshizo') });
  });

  it('that is opened again on a phone ends the view', async () => {
    useUi.setState({ viewport: PHONE });
    await see();
    act(() => useAssist.getState().setOpen(true));
    expect(stateNow()).toMatchObject({ view: undefined, comparing: false });
    expect(useAssist.getState().open).toBe(true);
  });
});
