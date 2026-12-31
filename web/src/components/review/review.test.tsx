// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import type { Finding, Report } from 'oak-format/engine/visual-lint/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveFile, setupDom } from '../../test/setup-dom';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { useWorkspace } from '../../store/workspace';
import { setActiveCanvas } from '../canvas/registry';
import { Rail } from '../shell/isles/Rail';
import { renderWithActions } from '../shell/isles/test-utils';
import { ReviewPanel } from './ReviewPanel';
import { useReview, watchReview } from './store';

const worker = vi.hoisted(() => ({ review: vi.fn(), fix: vi.fn() }));
vi.mock('../../drawing/reviewer', () => ({ reviewer: worker }));

setupDom();

const TEXT = '{"type":"flow","nodes":[{"id":"a"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}';
const FIXED = TEXT.replace('"to":"b"', '"to":"b","exit":"left"');

const finding = (key: string, more: Partial<Finding> = {}): Finding => ({
  key,
  id: 'R02',
  rule: 'edge-crossing',
  severity: 'medium',
  blocking: false,
  subject: ['a -> b'],
  paths: [['edges', 0]],
  context: { theme: 'light', width: null, scenario: 'initial', timeMs: 0 },
  measurement: { value: 1, unit: '', operator: '=', threshold: 0 },
  evidence: { confidence: 'verified', point: [50, 60] },
  message: `Mensaje ${key}`,
  suggestions: [],
  occurrences: [],
  ...more,
});

const report = (findings: Finding[], more: Partial<Report> = {}): Report => ({
  schema: 'oak-visual/1',
  profile: 'standard',
  revision: 'r',
  status: 'pass',
  ok: true,
  valid: true,
  complete: true,
  score: 100,
  scope: { rules: [], themes: [], widths: [], pages: 1 },
  coverage: { pass: 0, fail: 0, unknown: 0, suppressed: 0, na: 0, ratio: null },
  byRule: {},
  findings,
  pending: [],
  metrics: {},
  ...more,
});

const LINE = finding('line', { severity: 'high' });
const NODE = finding('node', { id: 'G04', subject: ['b'], paths: [['nodes', 1]], evidence: { confidence: 'verified', box: [10, 20, 30, 40] } });
const ADVICE = finding('advice', { id: 'P01', severity: 'info' });

const fixed = (more: Partial<FixResult> = {}): FixResult => ({
  revision: 'r',
  patch: { id: 'p', revision: 'r', edits: [], findings: ['line'] },
  text: FIXED,
  before: report([LINE, NODE]),
  after: report([NODE]),
  changed: ['a -> b'],
  left: [],
  ...more,
});

const reveal = vi.fn();
let svg: SVGSVGElement;

beforeEach(() => {
  document.body.innerHTML = `<svg data-oak="flow" viewBox="0 0 500 200">
    <g class="oak-edge" data-index="0"><path d="M0 0L1 1"/></g>
    <g class="oak-node" data-id="b" data-x="10" data-y="20" data-w="30" data-h="40"></g></svg>`;
  svg = document.querySelector('svg') as SVGSVGElement;
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.assign(svg, { getScreenCTM: () => null });
  setActiveCanvas({ svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal });
  reveal.mockClear();
  worker.review.mockReset().mockResolvedValue(report([ADVICE, NODE, LINE]));
  worker.fix.mockReset().mockResolvedValue(fixed());
  useReview.setState(useReview.getInitialState(), true);
  useWorkspace.setState({ files: [liveFile('f.json', 'flow', 'json')], current: 'f.json' });
  useDoc.setState({ file: 'f.json', text: TEXT, saved: TEXT, loading: false, access: 'edit', past: [], future: [] });
});

afterEach(() => {
  setActiveCanvas(undefined);
  vi.useRealTimers();
});

const open = async (): Promise<void> => {
  useReview.setState({ open: true });
  await act(() => useReview.getState().run());
  render(<ReviewPanel />);
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const marks = (): string[] => [...svg.querySelectorAll('.ov-review > *')].map((el) => `${el.localName} ${el.getAttribute('class')}`);

describe('the review by itself', () => {
  const settle = (): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(800));

  beforeEach(() => void vi.useFakeTimers());

  it('waits until the changes and the drawing settle, and looks once', async () => {
    const stop = watchReview();
    act(() => useDoc.setState({ text: `${TEXT} ` }));
    await act(() => vi.advanceTimersByTimeAsync(400));
    act(() => usePreview.setState({ revision: 7, busy: true }));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(worker.review).not.toHaveBeenCalled();
    act(() => usePreview.setState({ busy: false }));
    await settle();
    expect(worker.review).toHaveBeenCalledTimes(1);
    expect(worker.review.mock.calls[0]?.[0]).toEqual({ text: `${TEXT} `, format: 'json' });
    expect(useReview.getState()).toMatchObject({ status: 'ready', isStale: false, open: false });
    stop();
  });

  it('sends the drawing of the canvas only when it is the one of this text and page', async () => {
    const drawn = { svg: '<svg/>', width: 1, height: 1, legend: '' };
    const sent = async (): Promise<unknown> => {
      await act(() => useReview.getState().run());
      return worker.review.mock.lastCall?.[0];
    };
    act(() => usePreview.setState({ drawn, source: TEXT, file: 'f.json', page: '' }));
    expect(await sent()).toEqual({ text: TEXT, format: 'json', drawn: { text: TEXT, rendered: drawn } });
    for (const other of [{ source: FIXED }, { file: 'g.json' }, { page: 'p' }, { drawn: undefined }]) {
      act(() => usePreview.setState({ drawn, source: TEXT, file: 'f.json', page: '', ...other }));
      expect(await sent()).toEqual({ text: TEXT, format: 'json' });
    }
    act(() => usePreview.setState(usePreview.getInitialState(), true));
  });

  it('drops what it says of a text that changed meanwhile', async () => {
    let answer: (r: Report) => void = () => undefined;
    worker.review.mockReturnValueOnce(new Promise<Report>((resolve) => (answer = resolve)));
    const stop = watchReview();
    await settle();
    act(() => useDoc.setState({ text: FIXED }));
    expect((worker.review.mock.calls[0]?.[1] as AbortSignal).aborted).toBe(true);
    await act(async () => answer(report([LINE])));
    expect(useReview.getState().report).toBeUndefined();
    await settle();
    expect(useReview.getState().report?.findings).toHaveLength(3);
    stop();
  });

  it('does not look at a document that can only be read, nor shows its button', async () => {
    useDoc.setState({ access: 'view' });
    const stop = watchReview();
    await settle();
    expect(worker.review).not.toHaveBeenCalled();
    renderWithActions(<Rail />);
    expect(screen.queryByRole('button', { name: /Revisión/ })).toBeNull();
    stop();
  });

  it('forgets what it found when the page is another one', async () => {
    const stop = watchReview();
    await settle();
    act(() => useDoc.setState({ page: 'otra' }));
    expect(useReview.getState().report).toBeUndefined();
    stop();
  });
});

describe('the button of the review', () => {
  it('counts the findings with the colour of the worst one', async () => {
    renderWithActions(<Rail />);
    expect(button('Revisión visual').querySelector('[data-tone]')).toBeNull();
    await act(() => useReview.getState().run());
    const own = button('Revisión visual: 3 hallazgos, el peor es alto');
    expect(own.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('bad');
    expect(own.textContent).toBe('3');
    worker.review.mockResolvedValue(report([]));
    await act(() => useReview.getState().run());
    expect(button('Revisión visual').textContent).toBe('');
  });
});

describe('the panel of the review', () => {
  it('has the findings by how serious they are', async () => {
    await open();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Alto (1)', 'Medio (1)', 'Consejo (1)']);
    expect(within(screen.getByRole('region', { name: 'Consejo' })).queryByRole('button', { name: /^Arreglar/ })).toBeNull();
  });

  it('a finding selects its elements, brings them into view and stands out', async () => {
    await open();
    await userEvent.click(button(/^Mensaje line/));
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 0 });
    expect(reveal).toHaveBeenCalledWith({ x: -10, y: 0, w: 120, h: 120 });
    expect(marks()).toContain('circle rv rv-high rv-on');
    await userEvent.click(button(/^Mensaje node/));
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['b'] });
    expect(button(/^Mensaje node/).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a part of a long list, and the rest when a person asks for it', async () => {
    worker.review.mockResolvedValue(report(Array.from({ length: 250 }, (_, i) => finding(`f${i}`))));
    await open();
    const rows = (): number => screen.getAllByRole('listitem').length;
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Medio (250)');
    expect(rows()).toBe(100);
    await userEvent.click(button('Ver 100 más de Medio'));
    expect(rows()).toBe(200);
    expect(document.activeElement).toBe(button(/^Mensaje f100/));
    await userEvent.click(button('Ver 50 más de Medio'));
    expect(rows()).toBe(250);
    expect(screen.queryByRole('button', { name: /^Ver / })).toBeNull();
  });

  it('keeps in sight the finding that was chosen, wherever it is in the list', async () => {
    worker.review.mockResolvedValue(report(Array.from({ length: 250 }, (_, i) => finding(`f${i}`))));
    await open();
    act(() => useReview.getState().setFocus('f240'));
    expect(button(/^Mensaje f240/).getAttribute('aria-pressed')).toBe('true');
    expect(button('Ver 100 más de Medio')).toBeTruthy();
  });

  it('the marks go away when the text changes and when the panel closes', async () => {
    await open();
    expect(marks()).toHaveLength(3);
    act(() => useReview.setState({ isStale: true }));
    expect(marks()).toEqual([]);
    act(() => useReview.setState({ isStale: false }));
    expect(marks()).toHaveLength(3);
    act(() => useWorkspace.setState({}));
    act(() => useDoc.setState({ access: 'view' }));
    expect(marks()).toEqual([]);
  });

  it('says when all is fine, what was not measured and why it failed', async () => {
    worker.review.mockResolvedValue(report([]));
    await open();
    expect(screen.getByRole('status').textContent).toBe('Todo se ve bien.');
    worker.review.mockResolvedValue(report([], { complete: false, pending: [{ id: 'G01', reason: 'Hay errores.', count: 2 }] }));
    await userEvent.click(button('Revisar otra vez'));
    expect(await screen.findByText('Hay errores. (2 veces)')).toBeTruthy();
    expect(screen.queryByText('Todo se ve bien.')).toBeNull();
    worker.review.mockRejectedValue(new Error('se cayó'));
    await userEvent.click(button('Revisar otra vez'));
    expect((await screen.findByRole('alert')).textContent).toBe('se cayó');
  });
});

describe('a fix', () => {
  it('shows what changes and applies it as one step', async () => {
    await open();
    await userEvent.click(button('Arreglar: Mensaje line'));
    expect(worker.fix.mock.calls[0]?.[0]).toEqual({ text: TEXT, format: 'json', findings: ['line'] });
    expect(await screen.findByText('2 hallazgos → 1')).toBeTruthy();
    expect(screen.getByText('Cambia: a -> b')).toBeTruthy();
    expect(useDoc.getState().text).toBe(TEXT);
    await userEvent.click(button('Aplicar'));
    expect(useDoc.getState().text).toBe(FIXED);
    expect(useDoc.getState().past).toEqual([TEXT]);
    expect(useReview.getState().report?.findings).toEqual([NODE]);
    expect(document.activeElement).toBe(screen.getByRole('complementary'));
    act(() => useDoc.getState().undo());
    expect(useDoc.getState().text).toBe(TEXT);
  });

  it('what cannot be fixed is forgotten when the diagram changes', async () => {
    const { patch: _patch, ...none } = fixed({ text: TEXT, changed: [], left: [{ key: 'line', reason: 'no-way' }] });
    worker.fix.mockResolvedValue(none);
    const stop = watchReview();
    await act(() => useReview.getState().propose('line'));
    expect(useReview.getState().proposal?.result?.left).toHaveLength(1);
    act(() => useDoc.setState({ text: FIXED }));
    expect(useReview.getState().proposal).toBeUndefined();
    stop();
  });

  it('says that the time ran out', async () => {
    worker.fix.mockResolvedValue(fixed({ left: [{ key: 'node', reason: 'time' }] }));
    await open();
    await userEvent.click(button('Arreglar todo'));
    expect(await screen.findByText('Se acabó el tiempo antes de encontrar un arreglo.')).toBeTruthy();
    expect(screen.getByText('Queda 1 sin arreglar:')).toBeTruthy();
  });

  it('is looked for again when the diagram changed meanwhile', async () => {
    await open();
    await userEvent.click(button('Arreglar todo'));
    expect(worker.fix.mock.calls[0]?.[0]).toEqual({ text: TEXT, format: 'json' });
    const mine = TEXT.replace('"id":"a"', '"id":"a","label":"A"');
    act(() => useDoc.setState({ text: mine }));
    await userEvent.click(button('Aplicar'));
    expect(useDoc.getState().text).toBe(mine);
    expect(worker.fix.mock.calls[1]?.[0]).toMatchObject({ text: mine });
    expect(await screen.findByText(/^El diagrama cambió/)).toBeTruthy();
  });

  it('a line placed by hand changes only when a person asks for it, and only that one', async () => {
    const { patch: _patch, ...none } = fixed({ text: TEXT, changed: [], left: [{ key: 'line', reason: 'manual' }] });
    worker.fix.mockResolvedValueOnce(none);
    await open();
    await userEvent.click(button('Arreglar: Mensaje line'));
    expect(await screen.findByText('No hay un arreglo automático.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
    await userEvent.click(button('Que Oak trace otra vez a -> b'));
    expect(worker.fix.mock.calls[1]?.[0]).toEqual({ text: TEXT, format: 'json', findings: ['line'], withManual: true });
    expect(await screen.findByRole('button', { name: 'Aplicar' })).toBeTruthy();
  });
});
