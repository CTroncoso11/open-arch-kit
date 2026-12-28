// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Job, JobResult } from '../drawing/protocol';
import { useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import type { ExportChoice } from './formats';
import type { ExportOutcome, LocalExport } from './local/types';

type SheetRequest = Omit<Extract<Job, { kind: 'sheet' }>, 'kind' | 'fileRefs'>;

const exportLocallyMock = vi.hoisted(() => vi.fn<(request: LocalExport) => Promise<ExportOutcome>>());
const motionMock = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<Blob>>());
const copyPngMock = vi.hoisted(() => vi.fn<(png: Promise<Blob>) => Promise<'image' | 'html'>>());
const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest, signal?: AbortSignal) => Promise<Extract<JobResult, { kind: 'sheet' }>>>());

vi.mock('./local/index', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./local/index')>();
  return { ...actual, documentFile: vi.fn(), exportLocally: exportLocallyMock };
});
vi.mock('./local/motion', () => ({ exportMotion: motionMock }));
vi.mock('../drawing/index', () => ({ drawing: { sheet: sheetMock, preview: vi.fn(), convert: vi.fn(), start: vi.fn() } }));
vi.mock('./clipboard', () => ({ copyPng: copyPngMock, copyText: vi.fn() }));
vi.mock('../components/shell/convert', () => ({ showLosses: vi.fn() }));

const PAGES = {
  type: 'pages',
  pages: [
    { id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [], edges: [] } },
    { id: 'dos', name: 'Dos', diagram: { type: 'flow', nodes: [], edges: [] } },
  ],
};
const PAGES_TEXT = JSON.stringify(PAGES);
const CHOICE: ExportChoice = { format: 'png', scale: 2, background: 'solid', theme: 'light' };

const originalNotify = useUi.getState().notify;
const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
let downloads: string[] = [];

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((ok) => {
    resolve = ok;
  });
  return { promise, resolve };
}

beforeEach(() => {
  downloads = [];
  useDoc.setState({ file: 'paginas.json', text: PAGES_TEXT, saved: PAGES_TEXT, saveState: 'saved', page: 'uno' });
  useUi.setState({ notify: vi.fn(), toast: undefined });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:test') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  exportLocallyMock.mockReset();
  motionMock.mockReset();
  copyPngMock.mockReset();
  sheetMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  useUi.setState({ notify: originalNotify, toast: undefined });
  if (originalCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
  else Reflect.deleteProperty(URL, 'createObjectURL');
  if (originalRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
  else Reflect.deleteProperty(URL, 'revokeObjectURL');
});

describe('export names', () => {
  it('downloads a PNG with the page selected before the export finishes', async () => {
    const { downloadExport } = await import('./actions');
    const pending = deferred<ExportOutcome>();
    exportLocallyMock.mockReturnValue(pending.promise);

    const run = downloadExport(CHOICE);
    expect(exportLocallyMock).toHaveBeenCalledWith(expect.objectContaining({ file: 'paginas.json', page: 'uno', format: 'png' }));
    useDoc.setState({ page: 'dos' });
    pending.resolve({ blob: new Blob(['png'], { type: 'image/png' }) });
    await run;

    expect(downloads).toEqual(['paginas-uno.png']);
  });

  it('downloads a motion export with the page selected before the export finishes', async () => {
    const { downloadExport } = await import('./actions');
    sheetMock.mockResolvedValue({ kind: 'sheet', html: '<html></html>', svg: '<svg/>', name: 'paginas-uno', loopMs: 100 });
    const pending = deferred<Blob>();
    motionMock.mockReturnValue(pending.promise);

    const run = downloadExport({ ...CHOICE, format: 'gif' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(motionMock).toHaveBeenCalled();
    useDoc.setState({ page: 'dos' });
    pending.resolve(new Blob(['gif'], { type: 'image/gif' }));
    await run;

    expect(downloads).toEqual(['paginas-uno.gif']);
  });

  it('plays the case that is asked for, only in the formats that move', async () => {
    const { downloadExport } = await import('./actions');
    const text = JSON.stringify({ type: 'flow', nodes: [], scenarios: [{ id: 'Sin Pago', steps: [{ label: 'x' }] }] });
    useDoc.setState({ file: 'plan.json', text, saved: text, page: undefined });
    sheetMock.mockResolvedValue({ kind: 'sheet', html: '', svg: '', name: 'plan', loopMs: 100 });
    motionMock.mockResolvedValue(new Blob(['gif']));
    exportLocallyMock.mockResolvedValue({ blob: new Blob(['png']) });

    await downloadExport({ ...CHOICE, format: 'gif' }, undefined, { scenario: 'Sin Pago' });
    await downloadExport(CHOICE, undefined, { scenario: 'Sin Pago' });

    expect(JSON.parse(String(sheetMock.mock.calls[0]?.[0].text))).toMatchObject({ animate: { preset: 'scene', loop: false, steps: [{ label: 'x' }] } });
    expect(exportLocallyMock).toHaveBeenCalledWith(expect.objectContaining({ text }));
    expect(downloads).toEqual(['plan-sin-pago.gif', 'plan.png']);
  });

  it('says what a scene shows badly at the rate of the file, once each', async () => {
    const { downloadExport } = await import('./actions');
    const { showLosses } = await import('../components/shell/convert');
    const flash = { kind: 'set', step: 1, ms: 80 } as const;
    sheetMock.mockResolvedValue({ kind: 'sheet', html: '', svg: '', name: 'uno', loopMs: 30_000, scene: true, brief: [flash, flash, { kind: 'motion', name: 'latido', ms: 100 }] });
    motionMock.mockResolvedValue(new Blob(['gif']));

    await downloadExport({ ...CHOICE, format: 'gif' });

    expect(motionMock).toHaveBeenCalledWith('gif', '', 30_000, expect.objectContaining({ scene: true }));
    expect(showLosses).toHaveBeenCalledWith(expect.stringContaining('10 cuadros por segundo'), ['Paso 2: un cambio de aspecto, 80 ms', 'Animación latido, 100 ms']);
  });

  it('downloads the PNG fallback with the page selected before copying finishes', async () => {
    const { copyExportPng } = await import('./actions');
    const pending = deferred<ExportOutcome>();
    exportLocallyMock.mockReturnValue(pending.promise);
    copyPngMock.mockRejectedValue(new Error('no clipboard'));

    const run = copyExportPng(CHOICE);
    useDoc.setState({ page: 'dos' });
    pending.resolve({ blob: new Blob(['png'], { type: 'image/png' }) });
    await run;

    expect(downloads).toEqual(['paginas-uno.png']);
  });
});
