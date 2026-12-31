import type { SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import type { MotionPreset } from '../api/client';
import type { ExportFormat } from '../api/schemas';
import { drawing } from '../drawing/index';
import { pageAlone } from '../../../src/model/one-page.ts';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { showLosses } from '../components/shell/convert';
import { errorText } from '../api/errors';
import { stripExtension } from '../spec/codec';
import { currentFileDoc, currentView, useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import { copyPng, copyText } from './clipboard';
import { FORMAT_INFO, optionsFor, type ExportChoice } from './formats';
import { documentFile, exportLocally, isMotionFormat } from './local/index';
import { exportMotion } from './local/motion';
import type { LocalExport } from './local/types';
import type { MotionFormat } from './local/motion.worker';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { frameLoop } from 'oak-format/engine/motion-encode/loop.js';
import { slug } from 'oak-format/engine/names.js';
import { briefLines } from './brief';
import { withCase } from './variant';
import type { DocFormat } from '../../../src/sync/json-yjs.ts';

export { isMotionFormat };

export const isAbortError = (err: unknown): boolean => err instanceof Error && err.name === 'AbortError';

export interface ExportControl {
  signal?: AbortSignal;
  onProgress?: (share: number) => void;
  /** The id of the case that the animated formats play, in place of the animation of the diagram. */
  scenario?: string;
}

type MotionExportRequest = Omit<LocalExport, 'format'> & { format: MotionFormat };

function motionScale(value: number | undefined): 1 | 2 | 3 {
  return value === 2 || value === 3 ? value : 1;
}

/** Draws the sheet in the drawing worker and encodes its animation in the motion worker; it says what those frames show badly. */
export async function exportMotionBlob(request: MotionExportRequest): Promise<Blob> {
  const sheet = await drawing.sheet(
    {
      file: request.file,
      text: request.text,
      ...(request.page === undefined ? {} : { page: request.page }),
      format: request.format,
      options: request.options,
    },
    request.signal,
  );
  const blob = await exportMotion(request.format, sheet.html, sheet.loopMs, {
    scale: motionScale(request.options.scale),
    transparent: request.options.background === 'transparent',
    ...(sheet.scene ? { scene: true } : {}),
    ...(sheet.once ? { once: true } : {}),
    ...(request.onProgress === undefined ? {} : { onProgress: request.onProgress }),
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  if (sheet.brief) showLosses(playTexts().brief.title(FORMAT_INFO[request.format].label, frameLoop(sheet.loopMs, { scene: true }).fps), briefLines(sheet.brief));
  return blob;
}

export function saveBlob(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Saves the open document as JSON or .oak. */
export function downloadDocument(format: DocFormat): void {
  const { blob, name } = documentFile(format);
  saveBlob(blob, name);
}

/** The page of a pages document on the canvas: exports take only that page. */
export function shownPage(): string | undefined {
  const view = currentView();
  return view && view.kind !== 'plain' ? view.page.id : undefined;
}

function exportName(file: string, ext: string, suffix = '', page = shownPage()): string {
  return `${stripExtension(file.split('/').pop() ?? panelTexts().export.defaultName)}${page ? `-${page}` : ''}${suffix}.${ext}`;
}

const fileName = (file: string, format: ExportFormat, page: string | undefined, scenario: string | undefined): string =>
  exportName(file, FORMAT_INFO[format].ext, `${scenario === undefined ? '' : `-${slug(scenario, 'case')}`}${format === 'svg-animated' || format === 'webp-animated' ? panelTexts().export.animatedSuffix : ''}`, page);

const successText = (label: string, unsaved: boolean, scale?: number): string =>
  scale === undefined ? panelTexts().export.downloaded(label, unsaved) : panelTexts().export.scaledDown(scale);

/** `motion` plays that preset in the animated formats; everything runs in the browser. */
export async function downloadExport(choice: ExportChoice, motion?: MotionPreset, control: ExportControl = {}): Promise<void> {
  const { file, text, saveState } = useDoc.getState();
  const { notify } = useUi.getState();
  if (!file) return;
  const label = FORMAT_INFO[choice.format].label;
  notify(panelTexts().export.exporting(label));
  try {
    const options = motion ? { ...optionsFor(choice), motion } : optionsFor(choice);
    const page = shownPage();
    const scenario = FORMAT_INFO[choice.format].animated ? control.scenario : undefined;
    const content = scenario === undefined ? undefined : currentFileDoc();
    const name = fileName(file, choice.format, page, scenario);
    const unsaved = saveState !== 'saved';
    const request = {
      ...(content && scenario !== undefined ? withCase(file, content, page, scenario) : { file, text }),
      ...(page === undefined ? {} : { page }),
      options,
      ...(control.signal === undefined ? {} : { signal: control.signal }),
      ...(control.onProgress === undefined ? {} : { onProgress: control.onProgress }),
    };
    if (isMotionFormat(choice.format)) {
      saveBlob(await exportMotionBlob({ ...request, format: choice.format }), name);
      notify(successText(label, unsaved));
      return;
    }
    const outcome = await exportLocally({ ...request, format: choice.format });
    saveBlob(outcome.blob, name);
    notify(successText(label, unsaved, outcome.scale));
  } catch (err) {
    if (isAbortError(err)) return;
    notify(panelTexts().export.failed(errorText(err)), 'bad');
  }
}

/** PNG with the chosen look to the clipboard; without clipboard access (plain HTTP) it downloads the PNG instead. */
export async function copyExportPng(choice: ExportChoice): Promise<void> {
  const { file, text } = useDoc.getState();
  const { notify } = useUi.getState();
  if (!file) return;
  const page = shownPage();
  const name = exportName(file, 'png', '', page);
  const result = exportLocally({
    file,
    text,
    ...(page === undefined ? {} : { page }),
    format: 'png',
    options: optionsFor({ ...choice, format: 'png' }),
  });
  const png = result.then((outcome) => outcome.blob);
  try {
    const kind = await copyPng(png);
    const outcome = await result;
    notify(outcome.scale !== undefined ? panelTexts().export.scaledDown(outcome.scale) : kind === 'image' ? panelTexts().export.pngCopied : panelTexts().export.pngCopiedAsHtml);
  } catch (err) {
    try {
      const outcome = await result;
      saveBlob(outcome.blob, name);
      notify(outcome.scale !== undefined ? panelTexts().export.scaledDown(outcome.scale) : panelTexts().export.pngDownloadedInstead);
    } catch {
      notify(panelTexts().export.copyFailed(errorText(err)), 'bad');
    }
  }
}

interface ConversionDelivery {
  target: 'mermaid' | 'sql';
  dialect?: SqlDialect;
  label: string;
  deliver: (text: string, file: string, page: string | undefined) => Promise<void> | void;
  done: string;
}

/** What a format without pages takes: the open text, or its page on screen when it has several. */
function shownSource(file: string, text: string, page: string | undefined): { file: string; text: string } {
  const doc = currentFileDoc();
  const alone = doc && isPagesDoc(doc) ? pageAlone(doc, page) : undefined;
  return alone ? { file: `${stripExtension(file)}.json`, text: JSON.stringify(alone) } : { file, text };
}

/** Converts the open text in the drawing worker; `deliver` gets the converted source. */
async function convertAndDeliver({ target, dialect, label, deliver, done }: ConversionDelivery): Promise<void> {
  const { file, text } = useDoc.getState();
  const { notify } = useUi.getState();
  if (!file) return;
  const page = shownPage();
  try {
    const source = shownSource(file, text, page);
    const out = await drawing.convert(source.text, target, source.file, dialect);
    await deliver(out.text, file, page);
    notify(out.losses.length > 0 ? panelTexts().export.withWarnings(done, out.losses.length) : done);
    showLosses(panelTexts().export.lossy(label), out.losses);
  } catch (err) {
    notify(panelTexts().export.conversionFailed(label, errorText(err)), 'bad');
  }
}

const saveText = (ext: string) => (text: string, file: string, page: string | undefined): void =>
  saveBlob(new Blob([text], { type: 'text/plain' }), exportName(file, ext, '', page));

export const copyMermaid = (): Promise<void> => convertAndDeliver({ target: 'mermaid', label: 'Mermaid', deliver: copyText, done: panelTexts().export.mermaidCopied });

export const downloadMermaid = (): Promise<void> => convertAndDeliver({ target: 'mermaid', label: 'Mermaid', deliver: saveText('mmd'), done: panelTexts().export.mermaidDownloaded });

export const copySql = (dialect: SqlDialect): Promise<void> => convertAndDeliver({ target: 'sql', dialect, label: 'SQL', deliver: copyText, done: panelTexts().export.sqlCopied });

export const downloadSql = (dialect: SqlDialect): Promise<void> =>
  convertAndDeliver({ target: 'sql', dialect, label: 'SQL', deliver: saveText(`${dialect}.sql`), done: panelTexts().export.sqlDownloaded });
