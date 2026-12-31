// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { PreviewMeta } from '../../api/schemas';
import { BigError, DrawingError } from '../../drawing/client';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { ErrorBanner, NoticeBanner } from './CanvasOverlays';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined; problems?: Problem[] }>>(),
);

const drawAnywayMock = vi.hoisted(() => vi.fn<(file: string) => void>());

vi.mock('../../drawing/index', () => ({ drawing: { preview: previewMock, drawAnyway: drawAnywayMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

setupDom();

beforeEach(() => {
  previewMock.mockReset();
});

afterEach(() => {
  document.documentElement.lang = '';
  vi.useRealTimers();
  useDoc.setState({ file: undefined, text: '', loading: false });
  usePreview.setState({ error: undefined, errorReason: undefined, diagnostics: [] });
});

describe('NoticeBanner', () => {
  const NOTICES = [{ path: ['nodes', 0, 'class'], message: 'No existe el estilo «critco».' }, { path: ['nodes', 1, 'class'], message: 'No existe el estilo «pgo».' }];
  const show = (state: { showCode: boolean; error?: string }): void => {
    useUi.setState({ showCode: state.showCode });
    usePreview.setState({ error: state.error, meta: { kind: 'flow', nodes: 1, edges: 0, width: 1, height: 1, notices: NOTICES } });
    render(<NoticeBanner />);
  };
  afterEach(() => usePreview.setState({ meta: undefined }));

  it('says what the drawing left out while the code panel is closed', () => {
    show({ showCode: false });
    expect(screen.getByRole('status').textContent).toBe('No existe el estilo «critco».  (+1 más)');
  });

  it('says what a chart cannot show well, also over the code panel', () => {
    useUi.setState({ showCode: true });
    usePreview.setState({ error: undefined, meta: { kind: 'chart', nodes: 2, edges: 1, width: 1, height: 1, warnings: ['chart-unordered-axis: Líneas y áreas piden un eje ordenado (número o fecha)'] } });
    render(<NoticeBanner />);
    expect(screen.getByRole('status').textContent).toBe('Líneas y áreas piden un eje ordenado (número o fecha)');
  });

  it('leaves it to the code panel when it is open, and to the error when there is one', () => {
    show({ showCode: true });
    show({ showCode: false, error: 'Documento inválido' });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('ErrorBanner', () => {
  it('shows the line of the first diagnostic', () => {
    usePreview.setState({
      error: 'Documento inválido',
      diagnostics: [{ line: 4, col: 1, endCol: 2, message: 'nodo duplicado', path: '' }],
    });
    render(<ErrorBanner />);
    expect(screen.getByRole('alert').textContent).toContain('Línea 4: nodo duplicado');
  });

  it.each(['crash', 'offline', 'server'] as const)('offers Try again when the reason is %s, and asks for a new drawing', (errorReason) => {
    usePreview.setState({ error: panelTexts().preview.crashed, errorReason });
    render(<ErrorBanner />);
    const button = screen.getByRole('button', { name: panelTexts().preview.tryAgain });
    fireEvent.click(button);
    expect(usePreview.getState().error).toBeUndefined();
    expect(usePreview.getState().errorReason).toBeUndefined();
  });

  it('offers Reload when the worker file is missing', () => {
    usePreview.setState({ error: panelTexts().preview.newVersion, errorReason: 'missing' });
    render(<ErrorBanner />);
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeTruthy();
  });

  it('saves pending work before reloading after a missing worker', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const persist = vi.fn(async () => {
      useDoc.setState({ saveState: 'saved' });
    });
    useDoc.setState({ file: 'a.json', text: '{}', saveState: 'dirty', persist });
    usePreview.setState({ error: panelTexts().preview.newVersion, errorReason: 'missing' });
    render(<ErrorBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Recargar' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(persist).toHaveBeenCalledTimes(1);
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('does not reload and says why when pending work still cannot be saved', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const persist = vi.fn(async () => undefined);
    useDoc.setState({ file: 'a.json', text: '{}', saveState: 'error', persist });
    usePreview.setState({ error: panelTexts().preview.newVersion, errorReason: 'missing' });
    render(<ErrorBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Recargar' }));
    await vi.waitFor(() => expect(useUi.getState().toast).toBeTruthy());
    expect(persist).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('offers no button for a diagram that timed out or a browser that is too old', () => {
    usePreview.setState({ error: panelTexts().preview.tooLarge, errorReason: 'timeout' });
    const { rerender } = render(<ErrorBanner />);
    expect(screen.queryByRole('button')).toBeNull();
    usePreview.setState({ error: panelTexts().preview.unsupported, errorReason: 'unsupported' });
    rerender(<ErrorBanner />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([['es', 'Dibujar de todos modos'], ['en', 'Draw anyway']])('says calmly in %s why a very big diagram is not drawn, and draws it when asked', async (lang, name) => {
    document.documentElement.lang = lang;
    vi.useFakeTimers();
    const problems = [{ line: 1, col: 1, endCol: 2, message: 'Too big.', path: 'series', fixes: [], isNotice: true as const }];
    previewMock.mockRejectedValueOnce(new BigError('Too big.', problems)).mockResolvedValue({ html: '<svg/>', meta: undefined, problems: [] });
    useDoc.setState({ file: 'a.json', text: '{"big":1}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState()).toMatchObject({ errorReason: 'big', problems });
    render(<ErrorBanner />);
    expect(screen.getByRole('status').textContent).toContain('Too big.');
    fireEvent.click(screen.getByRole('button', { name }));
    expect(drawAnywayMock).toHaveBeenLastCalledWith('a.json');
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState()).toMatchObject({ html: '<svg/>', error: undefined, errorReason: undefined });
  });

  it('shows the English buttons', () => {
    document.documentElement.lang = 'en';
    usePreview.setState({ error: panelTexts().preview.newVersion, errorReason: 'missing' });
    render(<ErrorBanner />);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('keeps the error reason from a failed drawing request', async () => {
    vi.useFakeTimers();
    previewMock.mockRejectedValue(new DrawingError('crash', 'se cayó'));
    useDoc.setState({ file: 'a.json', text: '{}' });
    usePreview.getState().request(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState()).toMatchObject({ error: 'se cayó', errorReason: 'crash' });
    render(<ErrorBanner />);
    expect(screen.getByRole('button', { name: panelTexts().preview.tryAgain })).toBeTruthy();
  });
});
