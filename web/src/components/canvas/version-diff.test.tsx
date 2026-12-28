// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { ApiError } from '../../api/client';
import type { PreviewMeta } from '../../api/schemas';
import { DrawingError } from '../../drawing/client';
import { attachCollab, detachCollab, diagramLocked, lockCollab, receiveCollab, redoable, undoable, useDoc, type CollabLink } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useUi } from '../../store/ui';
import { Toast } from '../shell/Toast';
import { useSelection } from '../../store/selection';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { FLOW, stage, type Stage } from './canvas-fixture';
import { ErrorBanner } from './CanvasOverlays';
import { FRAME_CSS } from './css';
import { layer } from './overlay';
import { compareSides, focusDifference, paintVersionDiff, startComparison, stopComparison, useVersionDiff } from './version-diff';
import { VersionDiffBar } from './version-diff-bar';
import { NoticeSlot } from '../shell/isles/places';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined }>>(),
);

vi.mock('../../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

const VERSION: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'Antes' },
    { id: 'x', label: 'Viejo' },
  ],
  edges: [
    { from: 'a', to: 'b', label: 'sí' },
    { from: 'b', to: 'x' },
  ],
};

const VERSION_SVG =
  '<svg data-oak="flow"><g class="oak-node" data-id="x" data-x="600" data-y="10" data-w="90" data-h="40"><rect/></g>' +
  '<g class="oak-edge" data-index="1"><path d="M300 25L600 30"/><path class="oak-hit" d="M300 25L600 30"/></g></svg>';

const replyWith = (html: string): void => {
  previewMock.mockResolvedValue({ html, meta: undefined });
};

/** Opens FLOW (a, b «B», c) on a stub canvas and answers the version render with VERSION_SVG. */
function open(): Stage {
  const st = stage();
  replyWith(`<div class="oak-sheet">${VERSION_SVG}</div>`);
  return st;
}

const marks = (st: Stage): string[] => [...layer(st.svg, 'diff').querySelectorAll('[data-key]')].map((m) => `${m.getAttribute('class')} ${m.getAttribute('data-key')}`).sort();

const placeAt = (el: Element, { x, y, w, h }: Box): void => {
  Object.defineProperty(el, 'getBoundingClientRect', { value: () => ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }) });
};

/** Puts the stage's drawing in a sheet with a page header at `header` and a legend chip at `chip` (screen = drawing units). */
function sheetAround(st: Stage, header: Box, chip: Box = { x: 0, y: 400, w: 60, h: 14 }): { header: Box; legend: HTMLElement } {
  const sheet = document.createElement('div');
  sheet.className = 'oak-sheet';
  sheet.innerHTML = '<header class="page-header"><h1>Proceso</h1></header>';
  st.svg.replaceWith(sheet);
  sheet.append(st.svg);
  const legend = document.createElement('div');
  legend.className = 'legend';
  legend.innerHTML = '<span>Acción</span>';
  sheet.append(legend);
  const head = sheet.querySelector('header');
  if (!head || !legend.firstElementChild) throw new Error('sin hoja');
  placeAt(head, header);
  placeAt(legend.firstElementChild, chip);
  return { header, legend };
}

const settle = (): Promise<void> => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

beforeAll(() => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 1, y: 2, width: 30, height: 40 }) });
});

beforeEach(() => {
  previewMock.mockReset();
});

afterEach(() => {
  cleanup();
  stopComparison();
  detachCollab();
  useDoc.setState({ access: 'edit', file: undefined });
  usePreview.setState({ isInstead: false, html: undefined, source: undefined, file: undefined, page: '', meta: undefined, diagnostics: [], error: undefined, errorReason: undefined, busy: false, revision: 0 });
});

/** Puts the stage's diagram in a shared document this session may edit. */
function share(): void {
  const link: CollabLink = { access: 'edit', online: () => true, push: () => undefined, hold: () => undefined, undo: () => undefined, redo: () => undefined };
  attachCollab('demo.json', link);
  receiveCollab(FLOW);
}

const showBar = () =>
  render(
    <>
      <NoticeSlot />
      <VersionDiffBar />
    </>,
  );

describe('a change that nobody applied yet', () => {
  const sides = { before: resolveLook(VERSION), after: resolveLook(FLOW) };

  it('is marked only on the drawing of its result, with green, blue and red', async () => {
    const st = open();
    compareSides(sides);
    await settle();
    expect(marks(st)).toEqual([]);
    usePreview.setState({ isInstead: true });
    paintVersionDiff(st.svg);
    expect(marks(st).map((mark) => mark.split(' ')[1]).sort()).toEqual(expect.arrayContaining(['df-add', 'df-chg', 'df-del']));
    usePreview.setState({ isInstead: false });
    paintVersionDiff(st.svg);
    expect(marks(st)).toEqual([]);
  });

  it('goes on with other sides without giving the access back in between', async () => {
    open();
    compareSides(sides);
    await settle();
    const seen: boolean[] = [];
    const stop = useDoc.subscribe((s) => seen.push(s.comparing));
    compareSides({ ...sides, after: resolveLook(VERSION) });
    stop();
    expect(seen).not.toContain(false);
    expect(useVersionDiff.getState().comparison?.diff.items).toEqual([]);
  });

  it('is not marked without one of the sides, and the bar of the versions is not for it', () => {
    open();
    compareSides({ before: undefined, after: sides.after });
    expect(useVersionDiff.getState().comparison?.drawn).toBe(false);
    const { unmount, container } = showBar();
    expect(container.ownerDocument.querySelector('section')).toBeNull();
    unmount();
    expect(useVersionDiff.getState().comparison).toBeDefined();
  });
});

it('the marks have their colours in the styles of the canvas', () => {
  expect(FRAME_CSS).toContain('.oak-ov .df-add{stroke:#3e8a2c}');
  expect(FRAME_CSS).toContain('.oak-ov .df-chg{stroke:#1f6fc4}');
});

describe('what takes the place of something that goes away', () => {
  const OLD: Box = { x: 400, y: 0, w: 100, h: 50 };
  const node = (id: string, { x, y, w, h }: Box): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/></g>`;
  const boxIn = (el: Element | null | undefined): Box => {
    const [x = 0, y = 0, w = 0, h = 0] = ['x', 'y', 'width', 'height'].map((name) => Number(el?.getAttribute(name)));
    return { x, y, w, h };
  };
  const compare = async (now: JsonObject, body: string, before: JsonObject, svg: string): Promise<SVGGElement> => {
    const st = stage(now, body);
    replyWith(`<div class="oak-sheet"><svg data-oak="flow">${svg}</svg></div>`);
    startComparison('Entrega', before, 'texto');
    await settle();
    return layer(st.svg, 'diff');
  };
  const isAround = (outer: Box, inner: Box): boolean => outer.x < inner.x && outer.y < inner.y && outer.x + outer.w > inner.x + inner.w && outer.y + outer.h > inner.y + inner.h;

  it.each<[string, Box]>([
    ['in the same box', OLD],
    ['in a bigger one', { x: 380, y: -20, w: 200, h: 90 }],
    ['in one a bit to the side', { x: 410, y: 5, w: 100, h: 50 }],
  ])('leaves the dashed outline in sight, around the mark of the new one: %s', async (_name, box) => {
    const flow = (id: string): JsonObject => ({ type: 'flow', nodes: [{ id }], edges: [] });
    const diff = await compare(flow('new'), node('new', box), flow('old'), node('old', OLD));
    const ghost = diff.querySelector('rect.df-del');
    expect(isAround(boxIn(ghost), boxIn(diff.querySelector('rect.df-add')))).toBe(true);
    expect(ghost?.classList.contains('df-under')).toBe(false);
    expect(Number(diff.querySelector('.df-txt')?.getAttribute('y'))).toBeGreaterThan(boxIn(ghost).y + boxIn(ghost).h);
  });

  it('also when it is a free shape, but not around one that holds many things', async () => {
    const shape = (id: string, { x, y, w, h }: Box): string => `<g class="oak-shape" data-id="${id}" data-kind="rect" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/></g>`;
    const flow = (...shapes: string[]): JsonObject => ({ type: 'flow', nodes: [], edges: [], shapes: shapes.map((id) => ({ id, kind: 'rect', x: 0, y: 0, text: id })) });
    const room: Box = { x: 0, y: -200, w: 900, h: 600 };
    const diff = await compare(flow('room', 'new'), shape('room', room) + shape('new', OLD), flow('room', 'old'), shape('room', room) + shape('old', OLD));
    expect([...diff.querySelectorAll('[data-key]')].map((el) => el.getAttribute('data-key')).sort()).toEqual(['shape:new', 'shape:old']);
    const ghost = boxIn(diff.querySelector('rect.df-del'));
    expect(isAround(ghost, boxIn(diff.querySelector('rect.df-add')))).toBe(true);
    expect(ghost.w).toBeLessThan(200);
  });

  it('draws a connection that goes away over the one that has its same line', async () => {
    const flow = (kind: string): JsonObject => ({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', kind }] });
    const body = `${node('a', { x: 0, y: 0, w: 100, h: 50 })}${node('b', OLD)}<g class="oak-edge" data-index="0"><path d="M100 25L400 25"/></g>`;
    const diff = await compare(flow('async'), body, flow('sync'), body);
    const lines = [...diff.querySelectorAll('path')].map((line) => line.getAttribute('class'));
    expect(lines).toEqual([expect.stringContaining('df-add'), expect.stringContaining('df-del')]);
  });
});

describe('version comparison on the canvas', () => {
  it('outlines added and changed elements and ghosts removed ones at their old place', async () => {
    const st = open();
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    expect(previewMock).toHaveBeenCalledWith('version.json', JSON.stringify(VERSION), undefined, undefined, 'thumbnail');
    expect(marks(st)).toEqual(['df df-add node:c', 'df df-add df-e edge:b>c:#0', 'df df-chg node:b', 'df df-del df-e edge:b>x:#0', 'df df-del node:x'].sort());
    const ghost = layer(st.svg, 'diff').querySelector('rect.df-del');
    expect([ghost?.getAttribute('x'), ghost?.getAttribute('width')]).toEqual(['595', '100']);
    expect(layer(st.svg, 'diff').querySelector('.df-txt')?.textContent).toBe('Viejo');
    expect(layer(st.svg, 'diff').querySelector('path.df-del')?.getAttribute('d')).toBe('M300 25L600 30');
    expect(useVersionDiff.getState().comparison?.diff).toMatchObject({ added: 2, removed: 2, changed: 1 });
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
  });

  it('compares what is drawn: a shared style that changed marks the elements of the page that use it', async () => {
    const pages = (fill: string): JsonObject => ({
      type: 'pages',
      format: 2,
      styles: { '.critico': { order: 1, fill } },
      pages: [{ id: 'p', name: 'P', diagram: { ...FLOW, nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }] } }],
    });
    const st = stage(pages('#fde8e8'));
    replyWith(VERSION_SVG);
    startComparison('Entrega', pages('#e8f0fd'), 'texto');
    await settle();
    expect(useVersionDiff.getState().comparison?.diff.items.map((i) => [i.key, i.aspects])).toEqual([['node:a', ['estilo']]]);
    expect(marks(st)).toEqual(['df df-chg node:a']);
    expect(previewMock).toHaveBeenCalledWith('version.json', expect.stringContaining('"fill":"#e8f0fd"'), undefined, undefined, 'thumbnail');
  });

  it('puts the name of a removed element below its outline when an element on the canvas now sits there', async () => {
    const st = open();
    const covered = VERSION_SVG.replace('data-x="600" data-y="10"', 'data-x="410" data-y="10"');
    replyWith(`<div class="oak-sheet">${covered}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const name = layer(st.svg, 'diff').querySelector('.df-txt');
    expect(name?.textContent).toBe('Viejo');
    expect(name?.classList.contains('df-txt-out')).toBe(true);
    expect(Number(name?.getAttribute('y'))).toBeGreaterThan(10 + 40);
  });

  it('moves the name of a covered removed element off the lines on the canvas', async () => {
    const body =
      ['a:0:0', 'b:200:0', 'c:400:0'].map((n) => {
        const [id, x, y] = n.split(':');
        return `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="100" data-h="50"><rect/></g>`;
      }).join('') + '<g class="oak-edge" data-index="1"><path d="M300 25L300 80L520 80"/><path class="oak-hit" d="M300 25L300 80L520 80"/></g>';
    const st = stage(FLOW, body);
    const covered = VERSION_SVG.replace('data-x="600" data-y="10"', 'data-x="410" data-y="10"');
    replyWith(`<div class="oak-sheet">${covered}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const name = layer(st.svg, 'diff').querySelector('.df-txt');
    expect(name?.classList.contains('df-txt-out')).toBe(true);
    expect(Number(name?.getAttribute('y'))).toBeLessThan(10);
  });

  it('keeps the moved name of a covered removed element off the page header and its rule line', async () => {
    const body =
      ['a:0:0', 'b:200:0', 'c:400:0'].map((n) => {
        const [id, x, y] = n.split(':');
        return `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="100" data-h="50"><rect/></g>`;
      }).join('') + '<g class="oak-edge" data-index="1"><path d="M300 25L300 80L520 80"/><path class="oak-hit" d="M300 25L300 80L520 80"/></g>';
    const st = stage(FLOW, body);
    const { header } = sheetAround(st, { x: 0, y: -40, w: 700, h: 36 });
    const covered = VERSION_SVG.replace('data-x="600" data-y="10"', 'data-x="410" data-y="10"');
    replyWith(`<div class="oak-sheet">${covered}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const name = layer(st.svg, 'diff').querySelector('.df-txt');
    expect(name?.classList.contains('df-txt-out')).toBe(true);
    const y = Number(name?.getAttribute('y'));
    expect(y - 7).toBeGreaterThan(header.y + header.h);
    expect(Number(name?.getAttribute('x'))).toBeGreaterThan(500);
  });

  it('moves the legend below a removed element it would sit on, and back when the comparison ends', async () => {
    const st = open();
    const { legend } = sheetAround(st, { x: 0, y: -40, w: 700, h: 36 }, { x: 590, y: 30, w: 60, h: 14 });
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    expect(legend.style.marginTop).toBe(`${55 - 30 + 12}px`);
    stopComparison();
    expect(legend.style.marginTop).toBe('');
  });

  it('leaves the legend where it is when no removed element is under it', async () => {
    const st = open();
    const { legend } = sheetAround(st, { x: 0, y: -40, w: 700, h: 36 }, { x: 0, y: 80, w: 60, h: 14 });
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    expect(legend.style.marginTop).toBe('');
  });

  it('draws a removed element behind an element that now covers part of it, and fainter', async () => {
    const st = open();
    const covered = VERSION_SVG.replace('data-x="600" data-y="10"', 'data-x="490" data-y="10"');
    replyWith(`<div class="oak-sheet">${covered}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const diff = layer(st.svg, 'diff');
    const ghost = diff.querySelector('rect.df-del');
    const edge = diff.querySelector('path.df-del');
    expect(ghost?.classList.contains('df-under')).toBe(true);
    const ghosts = ghost?.closest('g[mask]');
    expect(ghosts).toBeTruthy();
    expect(edge?.closest('g[mask]')).toBe(ghosts);
    expect(diff.querySelector('.df-add')?.closest('g[mask]')).toBeNull();
    const id = /^url\(#(.+)\)$/.exec(ghosts?.getAttribute('mask') ?? '')?.[1] ?? '';
    const cuts = [...diff.querySelectorAll(`mask#${id} rect[fill="#000"]`)].map((r) => ['x', 'y', 'width', 'height'].map((k) => Number(r.getAttribute(k))));
    expect(cuts).toContainEqual([398, -2, 104, 54]);
  });

  it('outlines a turned removed element as it was drawn', async () => {
    const st = open();
    replyWith(`<div class="oak-sheet">${VERSION_SVG.replace('data-h="40"', 'data-h="40" data-rotate="90"')}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const ghost = layer(st.svg, 'diff').querySelector('rect.df-del');
    expect(ghost?.parentElement?.getAttribute('transform')).toBe('rotate(90 645 30)');
    expect(ghost?.getAttribute('x')).toBe('595');
  });

  it('keeps a removed element at full strength when its place is free', async () => {
    const st = open();
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    expect(layer(st.svg, 'diff').querySelector('rect.df-del')?.classList.contains('df-under')).toBe(false);
  });

  it('keeps the name of a removed element inside its outline when the place is free', async () => {
    const st = open();
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const name = layer(st.svg, 'diff').querySelector('.df-txt');
    expect(name?.classList.contains('df-txt-out')).toBe(false);
    expect(name?.getAttribute('y')).toBe('30');
  });

  const NODE_A = '<g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="100" data-h="50"><rect/></g>';
  const LINE = '<g class="oak-edge" data-index="0"><path d="M100 30L800 30"/><path class="oak-hit" d="M100 30L800 30"/></g>';
  const LINE_BELOW = '<g class="oak-edge" data-index="0"><path d="M100 30L100 300"/><path class="oak-hit" d="M100 30L100 300"/></g>';
  const EDGE_LABEL = '<g class="oak-elabel" data-index="0" data-x="625" data-y="22" data-w="40" data-h="16"><text>atajo</text></g>';

  it.each([
    ['a line', NODE_A + LINE],
    ['an edge label', NODE_A + LINE_BELOW + EDGE_LABEL],
  ])('moves the name of a removed element off %s that now crosses its free place', async (_, body) => {
    const st = stage(FLOW, body);
    replyWith(`<div class="oak-sheet">${VERSION_SVG}</div>`);
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    const diff = layer(st.svg, 'diff');
    const name = diff.querySelector('.df-txt');
    expect(diff.querySelector('rect.df-del')?.classList.contains('df-under')).toBe(false);
    expect(name?.classList.contains('df-txt-out')).toBe(true);
    expect(Number(name?.getAttribute('y'))).toBeGreaterThan(10 + 40);
  });

  it('keeps the diagram read-only while comparing and gives the access back after', () => {
    const st = open();
    share();
    startComparison('Entrega', VERSION, 'texto');
    expect(useDoc.getState()).toMatchObject({ comparing: true, access: 'view' });
    expect(diagramLocked(useDoc.getState())).toBe(true);
    stopComparison();
    expect(useDoc.getState()).toMatchObject({ comparing: false, access: 'edit' });
    expect(layer(st.svg, 'diff').childElementCount).toBe(0);
  });

  it('stays read-only after the comparison when the session lost its access while comparing', () => {
    open();
    share();
    startComparison('Entrega', VERSION, 'texto');
    lockCollab();
    stopComparison();
    expect(useDoc.getState()).toMatchObject({ comparing: false, access: 'view' });
    expect(diagramLocked(useDoc.getState())).toBe(true);
  });

  it('turns away a write while comparing even when the access says it may edit', () => {
    open();
    const text = useDoc.getState().text;
    startComparison('Entrega', VERSION, 'texto');
    useDoc.setState({ access: 'edit' });
    expect(diagramLocked(useDoc.getState())).toBe(true);
    expect(useDoc.getState().edit(() => ({ type: 'flow', nodes: [] }))).toBe(false);
    expect(useDoc.getState().text).toBe(text);
  });

  it('turns away every write while comparing (edits, text, undo), so the shared diagram cannot change', () => {
    open();
    const text = useDoc.getState().text;
    useDoc.setState({ past: ['{"type":"flow","nodes":[]}'] });
    startComparison('Entrega', VERSION, 'texto');
    expect(useDoc.getState().edit(() => ({ type: 'flow', nodes: [] }))).toBe(false);
    expect(useDoc.getState().replace({ type: 'flow', nodes: [] })).toBe(false);
    useDoc.getState().setText('{}');
    useDoc.getState().undo();
    expect(useDoc.getState().text).toBe(text);
    stopComparison();
    useDoc.getState().undo();
    expect(useDoc.getState().text).toBe('{"type":"flow","nodes":[]}');
  });

  it('offers neither undo nor redo while comparing, and both again after', () => {
    open();
    useDoc.setState({ past: ['{}'], future: ['{}'] });
    startComparison('Entrega', VERSION, 'texto');
    expect([undoable(useDoc.getState()), redoable(useDoc.getState())]).toEqual([false, false]);
    stopComparison();
    expect([undoable(useDoc.getState()), redoable(useDoc.getState())]).toEqual([true, true]);
  });

  it('takes the read-only notice out of the live region when the comparison ends', () => {
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    try {
      open();
      render(<Toast />);
      startComparison('Entrega', VERSION, 'texto');
      act(() => useDoc.getState().redo());
      expect(screen.getByRole('status').textContent).toMatch(/^Solo lectura mientras comparas/);
      act(() => stopComparison());
      expect(useUi.getState().toast).toBeUndefined();
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByRole('status').textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends when another page or document takes the canvas', () => {
    open();
    startComparison('Entrega', VERSION, 'texto');
    useDoc.getState().setPage('p2');
    expect(useVersionDiff.getState().comparison).toBeUndefined();
    expect(useDoc.getState().access).toBe('edit');
  });

  it('follows edits made while comparing', async () => {
    const st = open();
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    useDoc.setState({ text: JSON.stringify(VERSION) });
    paintVersionDiff(st.svg);
    expect(marks(st)).toEqual([]);
    expect(useVersionDiff.getState().comparison?.diff.items).toEqual([]);
  });

  it('focuses one difference: highlights it and brings it into view', async () => {
    const st = open();
    startComparison('Entrega', VERSION, 'texto');
    await settle();
    focusDifference('node:x');
    expect(layer(st.svg, 'diff').querySelector('.df-focus')?.getAttribute('data-key')).toBe('node:x');
    expect(st.revealed).toEqual([{ x: 1, y: 2, w: 30, h: 40 }]);
  });

  it('draws nothing for diagrams that are not graphs', () => {
    const st = open();
    startComparison('Entrega', { type: 'sequence', steps: [] }, 'Desde esta versión: +1 paso');
    expect(useVersionDiff.getState().comparison?.drawn).toBe(false);
    expect(layer(st.svg, 'diff').childElementCount).toBe(0);
  });

  const failVersionPreview = (err: unknown): Stage => {
    previewMock.mockImplementation((file) =>
      file === 'version.json' ? Promise.reject(err) : new Promise<{ html: string; meta: PreviewMeta | undefined }>(() => undefined),
    );
    return stage();
  };

  it.each(['missing', 'unsupported'] as const)('shows the canvas notice when the version preview fails with %s', async (reason) => {
    const message = reason === 'missing' ? panelTexts().preview.newVersion : panelTexts().preview.unsupported;
    const st = failVersionPreview(new DrawingError(reason, message));
    render(<ErrorBanner />);
    act(() => startComparison('Entrega', VERSION, 'texto'));
    await settle();
    expect(usePreview.getState()).toMatchObject({ error: message, errorReason: reason });
    expect(screen.getByRole('alert').textContent).toContain(message);
    if (reason === 'missing') expect(screen.getByRole('button', { name: panelTexts().preview.reload })).toBeTruthy();
    else expect(screen.queryByRole('button', { name: panelTexts().preview.reload })).toBeNull();
    expect(useVersionDiff.getState().comparison?.drawn).toBe(true);
    expect(layer(st.svg, 'diff').childElementCount).toBeGreaterThan(0);
  });

  it('falls back to the text summary when the version preview fails for another reason', async () => {
    const st = failVersionPreview(new ApiError(422, 'versión inválida'));
    showBar();
    act(() => startComparison('Entrega', VERSION, 'desde antes'));
    await settle();
    expect(usePreview.getState().error).toBeUndefined();
    expect(useVersionDiff.getState().comparison?.drawn).toBe(false);
    expect(screen.getByText('desde antes')).toBeTruthy();
    expect(layer(st.svg, 'diff').childElementCount).toBe(0);
  });
});

describe('VersionDiffBar', () => {
  it('lists the differences, focuses one on click and ends with Escape', async () => {
    const st = open();
    const user = userEvent.setup();
    showBar();
    act(() => startComparison('Entrega', VERSION, 'texto'));
    await settle();
    expect(screen.getByText('Comparando con «Entrega»')).toBeTruthy();
    expect(screen.getByText('2 agregados · 2 borrados · 1 cambiado')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Diferencias' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    await user.click(screen.getByRole('button', { name: /Viejo/ }));
    expect(st.revealed).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Viejo/ }).getAttribute('aria-pressed')).toBe('true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Comparación de versiones' })).toBeNull();
    expect(useDoc.getState().access).toBe('edit');
  });

  it('shows only the text summary for other diagram types, and ends with its button', async () => {
    open();
    const user = userEvent.setup();
    showBar();
    act(() => startComparison('Entrega', { type: 'sequence', steps: [] }, 'Desde esta versión: +1 paso'));
    expect(screen.getByText('Desde esta versión: +1 paso')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Diferencias' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Salir de la comparación' }));
    expect(useVersionDiff.getState().comparison).toBeUndefined();
  });

  const moving = (doc: JsonObject, count: number): JsonObject => ({ ...doc, animate: { steps: Array.from({ length: count }, (_x, i) => ({ ids: ['a'], label: `Paso ${i}` })) } });

  it('says a change of only the animation in one line, without marking anything', async () => {
    const st = stage(moving(FLOW, 3));
    replyWith(`<div class="oak-sheet">${VERSION_SVG}</div>`);
    showBar();
    act(() => startComparison('Entrega', moving(FLOW, 1), 'texto'));
    await settle();
    expect(screen.getByText('animación: 2 pasos nuevos')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Diferencias' })).toBeNull();
    expect(marks(st)).toEqual([]);
  });

  it('says it too for the other diagram types, once', () => {
    const doc = (count: number): JsonObject => moving({ type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b' }] }, count);
    stage(doc(2), '', 'sequence');
    showBar();
    act(() => startComparison('Entrega', doc(1), 'Sin cambios en las piezas'));
    expect(screen.getByText('Sin cambios en las piezas')).toBeTruthy();
    expect(screen.getByText('animación: 1 paso nuevo')).toBeTruthy();
    act(() => startComparison('Entrega', doc(1), 'Desde esta versión: animación: 1 paso nuevo'));
    expect(screen.queryByText('animación: 1 paso nuevo')).toBeNull();
  });
});
