// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlDialect } from '../../../../src/convert/to-sql/dialects.ts';
import type { ConvertResult, FileKind } from '../../api/schemas';
import { NETWORK_ERROR } from '../../api/errors';
import { formatOf } from '../../spec/codec';
import { useDoc } from '../../store/doc';
import { usePopups } from '../../store/popup';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { useMode } from '../../sync/mode';
import { liveFile, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { useCloud } from '../cloud/state';
import { announceCanvasPress } from '../ui/usePopover';
import { ExportMenu, resetExportFormats } from './ExportMenu';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

interface SheetRequest {
  file: string;
  text: string;
  page?: string;
  format: string;
  options: { scale?: number; background?: string; theme?: string; motion?: string };
}

interface SheetResult {
  kind: 'sheet';
  html: string;
  svg: string;
  name: string;
  loopMs: number;
}

interface PreparedFake {
  print: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

const convertMock = vi.hoisted(() =>
  vi.fn<(text: string, to: 'json' | 'oak' | 'mermaid' | 'sql', file?: string, dialect?: SqlDialect) => Promise<ConvertResult>>(),
);
const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest, signal?: AbortSignal) => Promise<SheetResult>>());
const rasterMock = vi.hoisted(() =>
  vi.fn<(html: string, options: { type: string; scale: number; transparent: boolean; tooLarge: string }) => Promise<{ blob: Blob; scale?: 1 | 2 | 3 }>>(),
);
const supportedMock = vi.hoisted(() => vi.fn<() => Promise<ReadonlySet<string>>>());
const fontMock = vi.hoisted(() => vi.fn(async () => 'FONT_CSS'));
const preparePrintMock = vi.hoisted(() => vi.fn<(html: string, signal?: AbortSignal) => Promise<PreparedFake>>());
const sheetImageMock = vi.hoisted(() => vi.fn<(html: string, css?: string) => Promise<{ image: HTMLImageElement; width: number; height: number }>>());
const pdfMock = vi.hoisted(() => vi.fn<(pixels: ImageData, width: number, height: number) => Promise<Blob>>());
const motionMock = vi.hoisted(() =>
  vi.fn<
    (
      format: 'gif' | 'webp-animated' | 'webm' | 'mp4',
      html: string,
      loopMs: number,
      options: { scale: 1 | 2 | 3; transparent: boolean; onProgress?: (share: number) => void; signal?: AbortSignal },
    ) => Promise<Blob>
  >(),
);

vi.mock('../../drawing/index', () => ({ drawing: { preview: vi.fn(), convert: convertMock, sheet: sheetMock, start: vi.fn() } }));
vi.mock('../../export/local/support', () => ({ supportedFormats: supportedMock }));
vi.mock('../../export/local/fonts', () => ({ fontFaceCss: fontMock }));
vi.mock('../../export/local/raster', () => ({ rasterize: rasterMock }));
vi.mock('../../export/local/sheet-image', () => ({ sheetImage: sheetImageMock }));
vi.mock('../../export/local/pdf', () => ({ imagePdf: pdfMock }));
vi.mock('../../export/local/print', () => ({ preparePrint: preparePrintMock }));
vi.mock('../../export/local/motion', () => ({ exportMotion: motionMock }));

setupDom();

let prints: PreparedFake[] = [];
const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  usePopups.getState().show(undefined);
  resetExportFormats();
  prints = [];
  useMode.setState({ mode: 'files' });
  useCloud.setState({ current: undefined });
  convertMock.mockReset();
  sheetMock.mockReset();
  sheetMock.mockImplementation(async (request) => ({
    kind: 'sheet',
    html: '<!doctype html><html><head></head><body><div class="oak-sheet">sheet</div></body></html>',
    svg: `<svg data-format="${request.format}"/>`,
    name: 'plano',
    loopMs: 0,
  }));
  rasterMock.mockReset();
  rasterMock.mockImplementation(async (_html, options) => ({
    blob: new Blob(['image'], { type: options.type === 'webp' ? 'image/webp' : 'image/png' }),
  }));
  supportedMock.mockReset();
  supportedMock.mockResolvedValue(new Set(ALL_FORMATS));
  fontMock.mockClear();
  preparePrintMock.mockReset();
  preparePrintMock.mockImplementation(async () => {
    const prepared: PreparedFake = { print: vi.fn(), dispose: vi.fn() };
    prints.push(prepared);
    return prepared;
  });
  sheetImageMock.mockReset();
  sheetImageMock.mockResolvedValue({ image: document.createElement('img'), width: 100, height: 50 });
  pdfMock.mockReset();
  pdfMock.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
  motionMock.mockReset();
  motionMock.mockImplementation(async (format) => new Blob([format], { type: format === 'gif' ? 'image/gif' : format === 'webp-animated' ? 'image/webp' : format === 'webm' ? 'video/webm' : 'video/mp4' }));
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, type: string) {
      if (type !== '2d') return null;
      const width = this.width;
      const height = this.height;
      return {
        fillStyle: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(width * height * 4), width, height, colorSpace: 'srgb' })),
      };
    },
  });
});

afterEach(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: originalGetContext });
});

const DOC_TEXT = 'flow\n  a -> b\n';
const ALL_FORMATS = ['svg', 'png', 'webp', 'pdf', 'svg-animated', 'gif', 'webp-animated', 'webm', 'mp4'];

function openFile(path: string, kind: FileKind = 'flow'): void {
  useWorkspace.setState({ files: [liveFile(path, kind, formatOf(path))], current: path });
  useDoc.setState({ file: path, text: DOC_TEXT, saved: DOC_TEXT, saveState: 'saved' });
}

function server(opts: { losses?: readonly string[]; text?: string } = {}): FetchCall[] {
  convertMock.mockReset();
  convertMock.mockResolvedValue({ text: opts.text ?? 'flowchart LR\n  a --> b\n', losses: [...(opts.losses ?? [])], from: 'oak' });
  return stubFetch(() => new Response('inesperado', { status: 500 }));
}

const apiCalls = (calls: readonly FetchCall[]): FetchCall[] => calls.filter((call) => call.url.startsWith('/api/'));
const sheetRequests = (format: string): SheetRequest[] => sheetMock.mock.calls.map((call) => call[0]).filter((request) => request.format === format);

function stubDownloads() {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:oak-test');
  const revokeObjectURL = vi.fn((_url: string) => undefined);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURL });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const downloaded = (): string[] => click.mock.contexts.flatMap((a) => (a instanceof HTMLAnchorElement ? [a.download] : []));
  return { createObjectURL, downloaded };
}

/** The panel opens from the Oak menu or the search, which show the popup `export`. */
const openPanel = (): void => act(() => usePopups.getState().show('export'));

async function openMenu() {
  const user = userEvent.setup();
  const writeText = vi.fn((_text: string) => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  const downloads = stubDownloads();
  render(<ExportMenu />);
  openPanel();
  return { user, writeText, ...downloads };
}

const radio = (group: string, name: string): HTMLElement => within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });

describe('ExportMenu', () => {
  it('sin archivo abierto no muestra el panel', () => {
    render(<ExportMenu />);
    openPanel();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('pone el foco dentro, y Escape lo cierra y lo devuelve a quien lo abrió', async () => {
    openFile('plano.oak');
    server();
    const trigger = createRef<HTMLButtonElement>();
    render(
      <>
        <button ref={trigger}>Oak</button>
        <ExportMenu returnFocus={trigger} />
      </>,
    );
    openPanel();
    const panel = screen.getByRole('dialog', { name: 'Exportar' });
    expect(panel.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(usePopups.getState().open).toBeUndefined();
    expect(document.activeElement).toBe(trigger.current);
  });

  it('Copiar como Mermaid convierte el texto abierto y lo copia', async () => {
    openFile('docs/flujo.oak');
    server();
    const { user, writeText } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Copiar como Mermaid' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('flowchart LR\n  a --> b\n'));
    expect(convertMock).toHaveBeenCalledWith(DOC_TEXT, 'mermaid', 'docs/flujo.oak', undefined);
    await waitFor(() => expect(useUi.getState().toast).toBe('Mermaid copiado'));
    expect(useUi.getState().notice).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sin HTTPS copia Mermaid con el comando de copia del navegador', async () => {
    openFile('docs/flujo.oak');
    server();
    const { user, writeText } = await openMenu();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    const execCommand = vi.fn((_cmd: string) => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    await user.click(screen.getByRole('button', { name: 'Copiar como Mermaid' }));

    await waitFor(() => expect(useUi.getState().toast).toBe('Mermaid copiado'));
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('las pérdidas de la conversión aparecen como aviso', async () => {
    openFile('docs/flujo.oak');
    server({ losses: ['zonas anidadas', 'íconos'] });
    const { user } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Copiar como Mermaid' }));

    await waitFor(() => expect(useUi.getState().notice).toEqual({ title: 'Mermaid no representa todo el diagrama', items: ['zonas anidadas', 'íconos'] }));
    expect(useUi.getState().toast).toBe('Mermaid copiado (con 2 advertencias)');
  });

  it('sin conexión avisa con el mismo mensaje al convertir', async () => {
    openFile('docs/flujo.oak');
    server();
    convertMock.mockRejectedValue(new Error(NETWORK_ERROR));
    const { user } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Copiar como Mermaid' }));

    await waitFor(() => expect(useUi.getState().toast).toBe(`No se pudo convertir a Mermaid: ${NETWORK_ERROR}`));
    expect(useUi.getState().toastTone).toBe('bad');
  });

  it('Descargar .mmd descarga <base>.mmd con el texto convertido', async () => {
    openFile('docs/flujo.oak');
    server();
    const { user, createObjectURL, downloaded } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Descargar .mmd' }));

    await waitFor(() => expect(downloaded()).toEqual(['flujo.mmd']));
    const blob = createObjectURL.mock.calls.at(-1)?.[0];
    expect(await blob?.text()).toBe('flowchart LR\n  a --> b\n');
    await waitFor(() => expect(useUi.getState().toast).toBe('.mmd descargado'));
  });

  it('la sección SQL solo aparece en diagramas er y ofrece los 5 dialectos', async () => {
    openFile('docs/flujo.oak');
    server();
    await openMenu();
    expect(screen.queryByRole('combobox', { name: 'Dialecto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copiar SQL' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Descargar .sql' })).toBeNull();
    cleanup();

    openFile('docs/modelo.json', 'er');
    server();
    await openMenu();
    const select = screen.getByRole('combobox', { name: 'Dialecto' });
    const labels = Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
    expect(labels).toEqual(['PostgreSQL', 'MySQL', 'MariaDB', 'SQLite', 'SQL Server']);
    expect(select).toHaveProperty('value', 'postgres');
  });

  it('Copiar SQL convierte con el dialecto elegido y lo recuerda', async () => {
    openFile('docs/modelo.json', 'er');
    server({ text: 'CREATE TABLE clientes (id INT);\n' });
    const { user, writeText } = await openMenu();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Dialecto' }), 'mysql');
    await user.click(screen.getByRole('button', { name: 'Copiar SQL' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('CREATE TABLE clientes (id INT);\n'));
    expect(convertMock).toHaveBeenCalledWith(DOC_TEXT, 'sql', 'docs/modelo.json', 'mysql');
    await waitFor(() => expect(useUi.getState().toast).toBe('SQL copiado'));
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    server();
    await openMenu();
    expect(screen.getByRole('combobox', { name: 'Dialecto' })).toHaveProperty('value', 'mysql');
  });

  it('Descargar .sql guarda <nombre>.<dialecto>.sql con el texto convertido', async () => {
    openFile('docs/modelo.json', 'er');
    server({ text: 'CREATE TABLE clientes (id INTEGER PRIMARY KEY);\n' });
    const { user, createObjectURL, downloaded } = await openMenu();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Dialecto' }), 'sqlite');
    await user.click(screen.getByRole('button', { name: 'Descargar .sql' }));

    await waitFor(() => expect(downloaded()).toEqual(['modelo.sqlite.sql']));
    const blob = createObjectURL.mock.calls.at(-1)?.[0];
    expect(await blob?.text()).toBe('CREATE TABLE clientes (id INTEGER PRIMARY KEY);\n');
    expect(convertMock).toHaveBeenCalledWith(DOC_TEXT, 'sql', 'docs/modelo.json', 'sqlite');
    await waitFor(() => expect(useUi.getState().toast).toBe('.sql descargado'));
  });

  it.each(['.json', '.oak', '.mmd', '.mermaid', '.d2', '.dsl'])('el SVG de plano%s se llama plano.svg y lleva las opciones', async (ext) => {
    openFile(`carpeta/plano${ext}`);
    const calls = server();
    const { user, downloaded } = await openMenu();
    await user.click(radio('Formato', 'SVG'));
    await user.click(screen.getByRole('button', { name: 'Descargar SVG' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano.svg']));
    expect(sheetRequests('svg').at(-1)).toEqual({ file: `carpeta/plano${ext}`, text: DOC_TEXT, format: 'svg', options: { background: 'solid', theme: 'light' } });
    expect(apiCalls(calls)).toEqual([]);
    await waitFor(() => expect(useUi.getState().toast).toBe('SVG descargado'));
  });

  it('manda escala, fondo y tema elegidos al exportar GIF, y los recuerda', async () => {
    openFile('plano.oak');
    const calls = server();
    const { user, downloaded } = await openMenu();
    await user.click(radio('Formato', 'GIF'));
    await user.click(radio('Escala', '3×'));
    await user.click(radio('Fondo', 'Transparente'));
    await user.click(radio('Tema', 'Oscuro'));
    await user.click(screen.getByRole('button', { name: 'Descargar GIF' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano.gif']));
    expect(sheetRequests('gif').at(-1)).toEqual({ file: 'plano.oak', text: DOC_TEXT, format: 'gif', options: { scale: 3, background: 'transparent', theme: 'dark' } });
    expect(motionMock).toHaveBeenCalledWith(
      'gif',
      '<!doctype html><html><head></head><body><div class="oak-sheet">sheet</div></body></html>',
      0,
      expect.objectContaining({ scale: 3, transparent: true }),
    );
    expect(apiCalls(calls)).toEqual([]);
    expect(JSON.parse(localStorage.getItem('oak-export') ?? '{}')).toEqual({ format: 'gif', scale: 3, background: 'transparent', theme: 'dark' });
  });

  it('exporta cada formato animado en el navegador con su extensión y sufijo', async () => {
    openFile('plano.oak');
    const calls = server();
    const { user, downloaded } = await openMenu();
    const cases = [
      { label: 'GIF', file: 'plano.gif', format: 'gif' },
      { label: 'WebP animado', file: 'plano-animado.webp', format: 'webp-animated' },
      { label: 'WebM', file: 'plano.webm', format: 'webm' },
      { label: 'MP4', file: 'plano.mp4', format: 'mp4' },
    ] as const;
    for (const [index, item] of cases.entries()) {
      motionMock.mockClear();
      if (index > 0) openPanel();
      await user.click(radio('Formato', item.label));
      await user.click(screen.getByRole('button', { name: `Descargar ${item.label}` }));
      await waitFor(() => expect(downloaded().at(-1)).toBe(item.file));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(motionMock.mock.calls.at(-1)?.[0]).toBe(item.format);
      expect(sheetRequests(item.format).at(-1)?.options).toMatchObject({ scale: 2, background: 'solid', theme: 'light' });
    }
    expect(apiCalls(calls)).toEqual([]);
  });

  it('muestra el progreso y cancela un formato animado', async () => {
    openFile('plano.oak');
    server();
    let signal: AbortSignal | undefined;
    motionMock.mockImplementationOnce(
      (_format, _html, _loopMs, options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.onProgress?.(0.4);
          options.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
        }),
    );
    const { user, downloaded } = await openMenu();
    await user.click(radio('Formato', 'GIF'));
    await user.click(screen.getByRole('button', { name: 'Descargar GIF' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Exportando GIF…'));
    const progress = screen.getByRole('progressbar');
    await waitFor(() => expect(progress).toHaveProperty('value', 0.4));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(downloaded()).toEqual([]);
  });

  it('manda el movimiento elegido solo en los formatos animados', async () => {
    openFile('plano.oak');
    server();
    const { user, downloaded } = await openMenu();
    await user.click(radio('Formato', 'PNG'));
    expect(screen.queryByRole('radiogroup', { name: 'Movimiento' })).toBeNull();
    await user.click(radio('Formato', 'SVG animado'));
    await user.click(radio('Movimiento', 'Recorrido'));
    await user.click(screen.getByRole('button', { name: 'Descargar SVG animado' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano-animado.svg']));
    expect(sheetRequests('svg-animated').at(-1)).toEqual({
      file: 'plano.oak',
      text: DOC_TEXT,
      format: 'svg-animated',
      options: { background: 'solid', theme: 'light', motion: 'walkthrough' },
    });
  });

  it('con «Según el diagrama» no manda movimiento', async () => {
    openFile('plano.oak');
    server();
    const { user, downloaded } = await openMenu();
    await user.click(radio('Formato', 'SVG animado'));
    await user.click(screen.getByRole('button', { name: 'Descargar SVG animado' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano-animado.svg']));
    expect(sheetRequests('svg-animated').at(-1)).toEqual({
      file: 'plano.oak',
      text: DOC_TEXT,
      format: 'svg-animated',
      options: { background: 'solid', theme: 'light' },
    });
  });

  it('el video siempre va con fondo sólido y el PDF sin escala', async () => {
    openFile('plano.oak');
    server();
    const { user } = await openMenu();
    await user.click(radio('Fondo', 'Transparente'));
    await waitFor(() => expect(radio('Formato', 'WebM')).toBeTruthy());
    await user.click(radio('Formato', 'WebM'));
    expect(radio('Fondo', 'Sólido').getAttribute('aria-checked')).toBe('true');
    expect(radio('Fondo', 'Transparente')).toHaveProperty('disabled', true);
    await user.click(radio('Formato', 'PDF'));
    expect(radio('Escala', '2×')).toHaveProperty('disabled', true);
  });

  it('deshabilita con su motivo los formatos que el navegador no puede crear', async () => {
    supportedMock.mockResolvedValue(new Set(['svg', 'png', 'pdf', 'svg-animated', 'gif']));
    openFile('plano.oak');
    server();
    await openMenu();

    await waitFor(() => expect(radio('Formato', 'WebP')).toHaveProperty('disabled', true));
    const webp = radio('Formato', 'WebP');
    expect(webp.getAttribute('title')).toBe(panelTexts().export.unsupportedFormat);
    expect(radio('Formato', 'MP4')).toHaveProperty('disabled', true);
    expect(radio('Formato', 'PNG')).toHaveProperty('disabled', false);
    expect(screen.getByText(/WebP, WebP animado, WebM, MP4/)).toBeTruthy();
  });

  it('la vista previa usa el SVG local con el tema elegido, animado para formatos con movimiento', async () => {
    openFile('plano.oak');
    const calls = server();
    const { user } = await openMenu();
    await waitFor(() => expect(screen.getByRole('img', { name: 'Vista previa de la exportación' })).toBeTruthy());
    expect(sheetRequests('svg').at(-1)).toEqual({ file: 'plano.oak', text: DOC_TEXT, format: 'svg', options: { background: 'solid', theme: 'light' } });
    expect(apiCalls(calls)).toEqual([]);

    await user.click(radio('Tema', 'Impresión'));
    await user.click(radio('Formato', 'GIF'));
    await waitFor(() =>
      expect(sheetRequests('svg-animated').at(-1)).toEqual({ file: 'plano.oak', text: DOC_TEXT, format: 'svg-animated', options: { background: 'solid', theme: 'print' } }),
    );
    expect(apiCalls(calls)).toEqual([]);
  });

  it.each([
    ['PNG', 'image/png'],
    ['WebP', 'image/webp'],
    ['SVG', 'image/svg+xml'],
    ['PDF', 'application/pdf'],
  ] as const)('%s no hace peticiones a las rutas de dibujo', async (label, mime) => {
    openFile('plano.oak');
    const calls = server();
    if (label === 'PNG' || label === 'WebP') {
      rasterMock.mockResolvedValue({ blob: new Blob(['image'], { type: mime }) });
    }
    const { user, createObjectURL, downloaded } = await openMenu();
    await user.click(radio('Formato', label));
    await user.click(screen.getByRole('button', { name: `Descargar ${label}` }));

    const ext = label.toLowerCase();
    await waitFor(() => expect(downloaded()).toEqual([`plano.${ext}`]));
    expect(createObjectURL).toHaveBeenCalled();
    expect(calls.filter((call) => call.url.startsWith('/api/'))).toEqual([]);
  });

  it('avisa cuando el navegador tiene que bajar la escala', async () => {
    openFile('plano.oak');
    server();
    rasterMock.mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }), scale: 1 });
    const { user, downloaded } = await openMenu();
    await user.click(screen.getByRole('button', { name: 'Descargar PNG' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano.png']));
    await waitFor(() => expect(useUi.getState().toast).toBe(panelTexts().export.scaledDown(1)));
  });

  it('prepara la impresión al abrir el menú, imprime en el clic y la descarta al cerrar sin imprimir', async () => {
    openFile('plano.oak');
    server();
    const { user } = await openMenu();
    await waitFor(() => expect(preparePrintMock).toHaveBeenCalledTimes(1));
    expect(sheetRequests('pdf').at(-1)).toEqual({ file: 'plano.oak', text: DOC_TEXT, format: 'pdf', options: { background: 'solid', theme: 'light' } });
    const prepared = prints.at(-1);
    expect(prepared).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: panelTexts().export.print })).toHaveProperty('disabled', false));
    await user.click(screen.getByRole('button', { name: panelTexts().export.print }));
    expect(prepared?.print).toHaveBeenCalledTimes(1);
    expect(prepared?.dispose).not.toHaveBeenCalled();
    cleanup();
    expect(prepared?.dispose).not.toHaveBeenCalled();

    openFile('plano.oak');
    server();
    const second = await openMenu();
    await waitFor(() => expect(prints.length).toBeGreaterThan(1));
    const discarded = prints.at(-1);
    await second.user.keyboard('{Escape}');
    await waitFor(() => expect(discarded?.dispose).toHaveBeenCalledTimes(1));
    expect(discarded?.print).not.toHaveBeenCalled();
  });

  it('mantiene Imprimir deshabilitado con «Preparando impresión…» hasta que la hoja está lista', async () => {
    openFile('plano.oak');
    server();
    let release: ((prepared: PreparedFake) => void) | undefined;
    preparePrintMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { user } = await openMenu();
    await waitFor(() => expect(preparePrintMock).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: panelTexts().export.printPreparing })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: panelTexts().export.print })).toBeNull();

    const prepared: PreparedFake = { print: vi.fn(), dispose: vi.fn() };
    release?.(prepared);
    await waitFor(() => expect(screen.getByRole('button', { name: panelTexts().export.print })).toHaveProperty('disabled', false));
    await user.click(screen.getByRole('button', { name: panelTexts().export.print }));
    expect(prepared.print).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('muestra el error si preparar la impresión falla mientras el menú está abierto', async () => {
    openFile('plano.oak');
    server();
    preparePrintMock.mockRejectedValueOnce(new Error('No se pudo preparar la hoja'));
    const { user } = await openMenu();

    await waitFor(() => expect(screen.getByText(/No se pudo preparar la hoja/)).toBeTruthy());
    const button = screen.getByRole('button', { name: panelTexts().export.print });
    expect(button).toHaveProperty('disabled', true);
    expect(prints).toHaveLength(0);
    expect(useUi.getState().toast).toBeUndefined();
    await user.keyboard('{Escape}');
  });

  it('avisa cuando el navegador bloquea la ventana de impresión', async () => {
    openFile('plano.oak');
    server();
    const { user } = await openMenu();
    await waitFor(() => expect(screen.getByRole('button', { name: panelTexts().export.print })).toHaveProperty('disabled', false));
    const prepared = prints.at(-1);
    prepared?.print.mockImplementationOnce(() => {
      throw new Error(panelTexts().export.printBlocked);
    });

    await user.click(screen.getByRole('button', { name: panelTexts().export.print }));

    expect(useUi.getState().toast).toBe(panelTexts().export.printBlocked);
    expect(useUi.getState().toastTone).toBe('bad');
  });

  it('aborta el dibujo al cerrar el menú y no prepara la impresión', async () => {
    openFile('plano.oak');
    server();
    const base = sheetMock.getMockImplementation();
    let signal: AbortSignal | undefined;
    let resolvePdf: ((result: SheetResult) => void) | undefined;
    sheetMock.mockImplementation((request, requestSignal) => {
      if (request.format === 'pdf') {
        signal = requestSignal;
        return new Promise<SheetResult>((resolve) => {
          resolvePdf = resolve;
        });
      }
      if (!base) throw new Error('missing sheet mock');
      return base(request, requestSignal);
    });
    const { user } = await openMenu();
    await waitFor(() => expect(signal).toBeTruthy());
    await user.keyboard('{Escape}');
    expect(signal?.aborted).toBe(true);
    resolvePdf?.({ kind: 'sheet', html: '<div class="oak-sheet"></div>', svg: '', name: 'plano', loopMs: 0 });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(preparePrintMock).not.toHaveBeenCalled();
  });

  it('aborta el dibujo anterior cuando cambian las opciones', async () => {
    openFile('plano.oak');
    server();
    const base = sheetMock.getMockImplementation();
    const pdfSignals: AbortSignal[] = [];
    sheetMock.mockImplementation((request, requestSignal) => {
      if (request.format === 'pdf') {
        if (requestSignal) pdfSignals.push(requestSignal);
        if (request.options.theme === 'light') return new Promise<SheetResult>(() => {});
        return Promise.resolve({ kind: 'sheet', html: '<div class="oak-sheet"></div>', svg: '', name: 'plano', loopMs: 0 });
      }
      if (!base) throw new Error('missing sheet mock');
      return base(request, requestSignal);
    });
    const { user } = await openMenu();
    await waitFor(() => expect(pdfSignals).toHaveLength(1));

    await user.click(radio('Tema', 'Oscuro'));

    await waitFor(() => expect(pdfSignals).toHaveLength(2));
    expect(pdfSignals[0]?.aborted).toBe(true);
    expect(sheetRequests('pdf').at(-1)?.options).toEqual({ background: 'solid', theme: 'dark' });
    await waitFor(() => expect(screen.getByRole('button', { name: panelTexts().export.print })).toHaveProperty('disabled', false));
  });

  it('descarta la hoja preparada si el menú se cierra mientras se prepara', async () => {
    openFile('plano.oak');
    server();
    let release: ((prepared: PreparedFake) => void) | undefined;
    let signal: AbortSignal | undefined;
    preparePrintMock.mockImplementationOnce(
      (_html, prepareSignal) =>
        new Promise((resolve) => {
          signal = prepareSignal;
          release = resolve;
        }),
    );
    const { user } = await openMenu();
    await waitFor(() => expect(release).toBeTruthy());

    await user.keyboard('{Escape}');
    expect(signal?.aborted).toBe(true);
    const prepared: PreparedFake = { print: vi.fn(), dispose: vi.fn() };
    release?.(prepared);
    await waitFor(() => expect(prepared.dispose).toHaveBeenCalledTimes(1));
    expect(prepared.print).not.toHaveBeenCalled();
  });

  it('pide los archivos de letra una sola vez al abrir el menú', async () => {
    openFile('plano.oak');
    server();
    const first = await openMenu();
    expect(fontMock).toHaveBeenCalledTimes(1);
    await first.user.keyboard('{Escape}');
    openPanel();
    expect(fontMock).toHaveBeenCalledTimes(1);
  });

  it('Copiar como PNG sin portapapeles de imágenes descarga el PNG', async () => {
    openFile('plano.oak');
    const calls = server();
    const { user, downloaded } = await openMenu();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn((_cmd: string) => false) });
    await user.click(screen.getByRole('button', { name: 'Copiar como PNG' }));

    await waitFor(() => expect(downloaded()).toEqual(['plano.png']));
    expect(sheetRequests('png').at(-1)).toEqual({
      file: 'plano.oak',
      text: DOC_TEXT,
      format: 'png',
      options: { scale: 2, background: 'solid', theme: 'light' },
    });
    expect(apiCalls(calls)).toEqual([]);
    expect(useUi.getState().toast).toBe('Este navegador no deja copiar imágenes aquí (sin HTTPS): se descargó el PNG');
  });

  it('entrega la promesa del PNG al portapapeles dentro del clic, como necesita Safari', async () => {
    openFile('plano.oak');
    server();
    const { user } = await openMenu();
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    let release: ((outcome: { blob: Blob }) => void) | undefined;
    rasterMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    class FakeClipboardItem {
      constructor(readonly data: Record<string, Promise<Blob>>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    const write = vi.fn<(items: readonly FakeClipboardItem[]) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText: vi.fn() } });

    await user.click(screen.getByRole('button', { name: 'Copiar como PNG' }));

    expect(write).toHaveBeenCalledTimes(1);
    const item = write.mock.calls[0]?.[0]?.[0];
    expect(item).toBeInstanceOf(FakeClipboardItem);
    expect(item?.data['image/png']).toBeInstanceOf(Promise);
    release?.({ blob: new Blob(['png'], { type: 'image/png' }) });
    await waitFor(() => expect(useUi.getState().toast).toBe('PNG copiado'));
  });

  it('se cierra cuando se presiona el lienzo', async () => {
    openFile('plano.oak');
    server();
    await openMenu();
    act(() => announceCanvasPress(window));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('al reabrir, la vista previa nunca muestra una URL ya revocada', async () => {
    openFile('plano.oak');
    server();
    const { user } = await openMenu();
    let n = 0;
    const revoked = new Set<string>();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((_blob: Blob) => `blob:oak-${++n}`) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn((url: string) => void revoked.add(url)) });
    const img = (): HTMLElement => screen.getByRole('img', { name: 'Vista previa de la exportación' });
    await user.keyboard('{Escape}');
    openPanel();
    await waitFor(() => expect(img().getAttribute('src')).toBe('blob:oak-1'));
    await user.keyboard('{Escape}');
    openPanel();
    expect(revoked.has(img().getAttribute('src') ?? '')).toBe(false);
    await waitFor(() => expect(img().getAttribute('src')).toBe('blob:oak-2'));
    expect(revoked.has('blob:oak-1')).toBe(true);
  });
});

describe('ExportMenu en modo colaborativo', () => {
  beforeEach(() => {
    useMode.setState({ mode: 'cloud', google: false, guestDays: 7 });
    useCloud.setState({ current: { id: 'd 1', title: 'Pedidos', format: 'oak', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'owner' } });
    useWorkspace.setState({ files: [], current: undefined });
    useUi.setState({ toast: undefined });
    useDoc.setState({ file: 'd 1.json', text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }), page: undefined });
  });

  const openCloudMenu = async () => {
    const user = userEvent.setup();
    const downloads = stubDownloads();
    render(<ExportMenu />);
    openPanel();
    return { user, panel: within(screen.getByRole('dialog', { name: 'Exportar' })), ...downloads };
  };
  const downloadButtons = (): string[] => within(screen.getByRole('dialog', { name: 'Exportar' })).getAllByRole('button', { name: /^Descargar/ }).map((b) => b.textContent ?? '');

  it('ofrece .json, .oak y .svg y los descarga desde la memoria del editor', async () => {
    const calls = server();
    const { user, panel, createObjectURL, downloaded } = await openCloudMenu();
    expect(downloadButtons()).toEqual(['Descargar .json', 'Descargar .oak', 'Descargar .svg', 'Descargar PNG', 'Descargar WebP', 'Descargar PDF']);
    expect(panel.queryByRole('link')).toBeNull();
    expect(panel.queryByRole('button', { name: 'Copiar como Mermaid' })).toBeNull();

    await user.click(panel.getByRole('button', { name: 'Descargar .oak' }));
    await waitFor(() => expect(downloaded()).toEqual(['pedidos.oak']));
    const blob = createObjectURL.mock.calls.at(-1)?.[0];
    expect(await blob?.text()).toMatch(/^flow/);
    expect(apiCalls(calls)).toEqual([]);
  });

  it('descarga .json, .oak y .svg sin pedir nada al servidor', async () => {
    const calls = server();
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar .json' }));
    await waitFor(() => expect(downloaded()).toEqual(['pedidos.json']));
    openPanel();
    await user.click(within(screen.getByRole('dialog', { name: 'Exportar' })).getByRole('button', { name: 'Descargar .svg' }));
    await waitFor(() => expect(downloaded()).toEqual(['pedidos.json', 'pedidos.svg']));
    expect(sheetRequests('svg').at(-1)).toEqual({ file: 'd 1.json', text: useDoc.getState().text, format: 'svg', options: {} });
    expect(apiCalls(calls)).toEqual([]);
  });

  it.each([
    ['pages', ['Descargar .json', 'Descargar PNG', 'Descargar WebP', 'Descargar PDF']],
  ] as const)('un documento %s solo ofrece .json de los archivos del servidor', async (kind, buttons) => {
    useWorkspace.setState({ files: [liveFile('d 1.json', kind, 'json')], current: 'd 1.json' });
    const { panel } = await openCloudMenu();
    expect(downloadButtons()).toEqual(buttons);
    expect(panel.getByText(/solo en \.json/)).toBeTruthy();
  });

  it('usa el tipo vivo del documento, no el de la lista', async () => {
    useCloud.setState({ current: { id: 'd 1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'owner' } });
    useWorkspace.setState({ files: [liveFile('d 1.json', 'pages', 'json')], current: 'd 1.json' });
    await openCloudMenu();
    expect(downloadButtons()).toEqual(['Descargar .json', 'Descargar PNG', 'Descargar WebP', 'Descargar PDF']);
  });

  it('dibuja PNG en el navegador, muestra el progreso y lo guarda con el título', async () => {
    const calls = server();
    let release: ((outcome: { blob: Blob }) => void) | undefined;
    rasterMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar PNG' }));
    expect(panel.getByRole('status').textContent).toContain('Exportando PNG…');
    expect(panel.getByRole('button', { name: 'Descargar PDF' }).hasAttribute('disabled')).toBe(true);
    release?.({ blob: new Blob(['png'], { type: 'image/png' }) });
    await waitFor(() => expect(downloaded()).toEqual(['Pedidos.png']));
    expect(sheetRequests('png').at(-1)).toMatchObject({ file: 'd 1.json', text: useDoc.getState().text, format: 'png' });
    expect(sheetRequests('png').at(-1)?.options).toEqual({ scale: 2, background: 'solid', theme: 'light' });
    expect(apiCalls(calls)).toEqual([]);
    expect(useUi.getState().toast).toBe('PNG descargado');
  });

  it('avisa cuando un PNG se exporta con una escala menor', async () => {
    server();
    rasterMock.mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }), scale: 1 });
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar PNG' }));
    await waitFor(() => expect(downloaded()).toEqual(['Pedidos.png']));
    expect(useUi.getState().toast).toBe(panelTexts().export.scaledDown(1));
  });

  it('ofrece GIF, WebP animado, WebM y MP4 solo si el diagrama tiene movimiento', async () => {
    server();
    await openCloudMenu();
    expect(downloadButtons()).not.toContain('Descargar WebM');
    expect(downloadButtons()).not.toContain('Descargar GIF');
    cleanup();
    useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], animate: { preset: 'build' } }) });
    await openCloudMenu();
    await waitFor(() =>
      expect(downloadButtons()).toEqual([
        'Descargar .json',
        'Descargar .oak',
        'Descargar .svg',
        'Descargar PNG',
        'Descargar WebP',
        'Descargar PDF',
        'Descargar GIF',
        'Descargar WebP animado',
        'Descargar WebM',
        'Descargar MP4',
      ]),
    );
  });

  it('deshabilita WebM y MP4 con su motivo cuando el navegador no los puede crear', async () => {
    supportedMock.mockResolvedValue(new Set(['svg', 'png', 'pdf', 'svg-animated', 'gif', 'webp', 'webp-animated']));
    server();
    useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], animate: { preset: 'build' } }) });
    const { panel } = await openCloudMenu();
    const webm = await waitFor(() => panel.getByRole('button', { name: 'Descargar WebM' }));
    await waitFor(() => expect(webm.hasAttribute('disabled')).toBe(true));
    expect(webm.getAttribute('title')).toBe(panelTexts().export.unsupportedFormat);
    expect(panel.getByRole('button', { name: 'Descargar MP4' }).getAttribute('title')).toBe(panelTexts().export.unsupportedFormat);
    expect(panel.getByRole('button', { name: 'Descargar GIF' }).hasAttribute('disabled')).toBe(false);
  });

  it('exporta los formatos animados en el navegador con las opciones guardadas y el título', async () => {
    const calls = server();
    useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], animate: { preset: 'build' } }) });
    const { user, downloaded } = await openCloudMenu();
    const cases = [
      { label: 'GIF', file: 'Pedidos.gif', format: 'gif' },
      { label: 'WebP animado', file: 'Pedidos.webp', format: 'webp-animated' },
      { label: 'WebM', file: 'Pedidos.webm', format: 'webm' },
      { label: 'MP4', file: 'Pedidos.mp4', format: 'mp4' },
    ] as const;
    for (const item of cases) {
      motionMock.mockClear();
      const reopened = within(screen.getByRole('dialog', { name: 'Exportar' }));
      await user.click(reopened.getByRole('button', { name: `Descargar ${item.label}` }));
      await waitFor(() => expect(downloaded().at(-1)).toBe(item.file));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(motionMock.mock.calls.at(-1)?.[0]).toBe(item.format);
      expect(sheetRequests(item.format).at(-1)?.options).toMatchObject({ scale: 2, background: 'solid', theme: 'light' });
      if (item.format !== 'mp4') openPanel();
    }
    expect(apiCalls(calls)).toEqual([]);
  });

  it('muestra el progreso y cancela un formato animado en la nube', async () => {
    server();
    useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], animate: { preset: 'build' } }) });
    let signal: AbortSignal | undefined;
    motionMock.mockImplementationOnce(
      (_format, _html, _loopMs, options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.onProgress?.(0.3);
          options.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
        }),
    );
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar GIF' }));

    await waitFor(() => expect(panel.getByRole('status').textContent).toContain('Exportando GIF…'));
    const progress = panel.getByRole('progressbar');
    await waitFor(() => expect(progress).toHaveProperty('value', 0.3));
    await user.click(panel.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(downloaded()).toEqual([]);
  });

  it('si el dibujo local del PDF falla lo dice en español', async () => {
    server();
    sheetImageMock.mockRejectedValue(new Error('No se pudo dibujar la hoja'));
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(useUi.getState().toast).toBe('No se pudo exportar PDF: No se pudo dibujar la hoja'));
    expect(useUi.getState().toastTone).toBe('bad');
    expect(downloaded()).toEqual([]);
  });

  it('si el dibujo local del SVG falla avisa en español y no guarda nada', async () => {
    server();
    const base = sheetMock.getMockImplementation();
    sheetMock.mockImplementation(async (request, signal) => {
      if (request.format === 'svg') throw new Error('Solo los diagramas de una página se exportan a SVG.');
      if (!base) throw new Error('missing sheet mock');
      return base(request, signal);
    });
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar .svg' }));
    await waitFor(() => expect(useUi.getState().toast).toBe('No se pudo descargar .svg: Solo los diagramas de una página se exportan a SVG.'));
    expect(useUi.getState().toastTone).toBe('bad');
    expect(downloaded()).toEqual([]);
  });

  it('sin conexión descarga el JSON abierto sin llamar al servidor', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    const { user, panel, downloaded } = await openCloudMenu();
    await user.click(panel.getByRole('button', { name: 'Descargar .json' }));
    await waitFor(() => expect(downloaded()).toEqual(['pedidos.json']));
  });

  it('los botones ocupan una columna: ninguna fila más ancha que el panel', async () => {
    server();
    const { panel } = await openCloudMenu();
    const row = panel.getByRole('button', { name: 'Descargar .json' }).parentElement;
    expect(row?.className).toContain('grid-cols-1');
    for (const b of panel.getAllByRole('button', { name: /^Descargar/ })) expect(b.className).toContain('w-full');
  });

  it('deja elegir el caso que exporta una animación', async () => {
    server();
    useDoc.setState({ text: JSON.stringify({ type: 'flow', format: 3, nodes: [{ id: 'a' }], edges: [], scenarios: [{ id: 'mal', title: 'Sin pago', steps: [{ label: 'x' }] }] }) });
    const { user, panel, downloaded } = await openCloudMenu();
    await user.selectOptions(panel.getByRole('combobox'), 'mal');
    await user.click(panel.getByRole('button', { name: 'Descargar GIF' }));
    await waitFor(() => expect(downloaded()).toEqual(['Pedidos-mal.gif']));
  });

  it('sin documento abierto no muestra el panel', () => {
    useCloud.setState({ current: undefined });
    render(<ExportMenu />);
    openPanel();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
