import { Fragment, useEffect, useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { MOTION_PRESETS, type MotionPreset } from '../../api/client';
import { EXPORT_BACKGROUNDS, EXPORT_FORMATS, EXPORT_SCALES, EXPORT_THEMES, type ExportFormat } from '../../api/schemas';
import {
  copyExportPng,
  copyMermaid,
  copySql,
  downloadExport,
  downloadMermaid,
  downloadSql,
  exportMotionBlob,
  isAbortError,
  isMotionFormat,
  saveBlob,
  shownPage,
  type ExportControl,
} from '../../export/actions';
import { BACKGROUND_LABELS, FORMAT_INFO, THEME_LABELS, loadChoice, loadSqlDialect, optionsFor, saveChoice, saveSqlDialect, type ExportChoice } from '../../export/formats';
import { fontFaceCss } from '../../export/local/fonts';
import { documentFile, exportLocally } from '../../export/local/index';
import { supportedFormats } from '../../export/local/support';
import { useExportPreview } from '../../export/useExportPreview';
import { usePreparedPrint } from '../../export/usePreparedPrint';
import { SQL_DIALECTS, SQL_DIALECT_LABELS, SqlDialectSchema, type SqlDialect } from '../../../../src/convert/to-sql/dialects.ts';
import { isObject } from 'oak-format/engine/model/model.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { scenariosIn } from 'oak-format/engine/scene/index.js';
import { slug } from 'oak-format/engine/names.js';
import { currentFileDoc, useDoc, useParsedDoc } from '../../store/doc';
import { withCase } from '../../export/variant';
import { usePreview } from '../../store/preview';
import { usePopup, type Popup } from '../../store/popup';
import { useUi } from '../../store/ui';
import { useCurrentFile } from '../../store/workspace';
import { cloudExportsFor, type CloudExport } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { MOTION_LABELS } from '../canvas/player/presets';
import { useCloud, useCollab } from '../cloud/state';
import { Button, buttonClass } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { Select } from '../ui/Select';
import { popupClass } from '../ui/ActionMenu';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { DocFormat } from '../../../../src/sync/json-yjs.ts';

const TEXTS = shellTexts().export;

type MotionChoice = MotionPreset | 'flow';

let browserFormats: Promise<ReadonlySet<ExportFormat>> | undefined;
let fontsRequested = false;

/** Formats the browser can make, asked once per page load on the first open of the menu. */
const loadFormats = (): Promise<ReadonlySet<ExportFormat>> => {
  browserFormats ??= supportedFormats();
  return browserFormats;
};

/** Forgets the cached answer (tests). */
export const resetExportFormats = (): void => {
  browserFormats = undefined;
  fontsRequested = false;
};

/** Downloads the Lato files once on the first open of the menu, so the first image export does not wait for them. */
function prefetchFonts(): void {
  if (fontsRequested) return;
  fontsRequested = true;
  void fontFaceCss().catch(() => undefined);
}

function useSupportedFormats(open: boolean): ReadonlySet<ExportFormat> | undefined {
  const [formats, setFormats] = useState<ReadonlySet<ExportFormat> | undefined>(undefined);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadFormats().then(
      (list) => {
        if (live) setFormats(list);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open]);
  return formats;
}

interface Option<T> {
  value: T;
  label: string;
  disabled?: boolean;
  reason?: string;
}

function Segmented<T extends string | number>({ label, value, options, onChange, disabled = false }: { label: string; value: T; options: readonly Option<T>[]; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <span id={id} className="text-[10px] font-bold tracking-[.08em] text-muted uppercase">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            disabled={disabled || o.disabled}
            title={o.reason}
            onClick={() => onChange(o.value)}
            className={buttonClass('default', o.value === value && !disabled, 'h-6 px-2 text-[11px]')}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Thumbnail({ url, loading, error }: { url: string | undefined; loading: boolean; error: string | undefined }) {
  let body: ReactNode;
  if (error) body = <span className="text-risk">{error}</span>;
  else if (url) body = <img src={url} alt={TEXTS.preview} className="max-h-full max-w-full object-contain" />;
  else body = <span>{TEXTS.generating}</span>;
  return (
    <div
      aria-busy={loading}
      className="flex h-36 items-center justify-center overflow-hidden rounded border border-line p-1.5 text-center text-[11px] text-muted [background:repeating-conic-gradient(#eef2f2_0_25%,#fff_0_50%)_0_0/14px_14px]"
    >
      {body}
    </div>
  );
}

interface ExportMenuProps {
  /** Takes the focus when Escape closes the panel: the button it came from. */
  returnFocus?: RefObject<HTMLElement | null>;
}

interface ExportPanelProps extends ExportMenuProps {
  popup: Popup<HTMLDivElement>;
  disabled: boolean;
  children: ReactNode;
}

/** The export panel, popup `export`: focus moves in on open, Escape or a press outside closes it. */
function ExportPanel({ popup: { open, close, root }, disabled, returnFocus, children }: ExportPanelProps) {
  const titleId = useId();
  const shown = open && !disabled;

  useEffect(() => {
    if (shown) root.current?.querySelector<HTMLElement>('button[aria-checked="true"]:not(:disabled), button:not(:disabled), a[href]')?.focus();
  }, [shown, root]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    close();
    returnFocus?.current?.focus();
  };

  if (!shown) return null;
  return (
    <div ref={root} className="contents" onKeyDown={onKeyDown}>
      <div
        role="dialog"
        aria-labelledby={titleId}
        className={popupClass('top-left', 'pointer-events-auto flex max-h-[calc(100dvh-88px)]! w-[300px] flex-col gap-2.5 p-3! max-sm:w-[calc(100vw-24px)] [&>*]:shrink-0')}
      >
        <h2 id={titleId} className="m-0 text-xs font-bold text-navy">
          {TEXTS.button}
        </h2>
        {children}
      </div>
    </div>
  );
}

const CLOUD_EXPORT_LABEL: Record<CloudExport, string> = { json: '.json', oak: '.oak', svg: '.svg' };

/** Drawn formats the panel makes locally; the animated formats only for diagrams that move. */
const DRAWN_FORMATS = ['png', 'webp', 'pdf'] as const satisfies readonly ExportFormat[];
const ANIMATED_FORMATS = ['gif', 'webp-animated', 'webm', 'mp4'] as const satisfies readonly ExportFormat[];
type DrawnExport = (typeof DRAWN_FORMATS)[number] | (typeof ANIMATED_FORMATS)[number];

/** Saves the open document as JSON or .oak from memory. */
async function downloadCloudDocument(format: DocFormat): Promise<void> {
  const { notify } = useUi.getState();
  try {
    const { blob, name } = documentFile(format);
    saveBlob(blob, name);
  } catch (err) {
    notify(TEXTS.downloadFailed(CLOUD_EXPORT_LABEL[format], errorText(err)), 'bad');
  }
}

/** Draws the open document as standalone SVG in the browser, with the name the cloud export used. */
async function downloadCloudSvg(title: string): Promise<void> {
  const { file, text } = useDoc.getState();
  const { notify } = useUi.getState();
  if (!file) return;
  try {
    const page = shownPage();
    const outcome = await exportLocally({ file, text, ...(page === undefined ? {} : { page }), format: 'svg', options: {} });
    saveBlob(outcome.blob, `${slug(title)}.svg`);
  } catch (err) {
    notify(TEXTS.downloadFailed(CLOUD_EXPORT_LABEL.svg, errorText(err)), 'bad');
  }
}

async function downloadCloudExport(docTitle: string, format: CloudExport): Promise<void> {
  if (format === 'svg') return downloadCloudSvg(docTitle);
  return downloadCloudDocument(format);
}

/** The case that the animated formats play, when the diagram has cases to choose from. */
function useCaseChoice() {
  const doc = useParsedDoc();
  const cases = doc ? scenariosIn(doc) : [];
  const [picked, setPicked] = useState('');
  const scenario = cases.some(({ id }) => id === picked) ? picked : undefined;
  const select = cases.length > 0 && (
    <div className="flex flex-col gap-1">
      <span aria-hidden className={CAPTION}>
        {playTexts().stage.exportWhat}
      </span>
      <Select
        label={playTexts().stage.exportWhat}
        value={scenario ?? ''}
        blank={playTexts().stage.wholeDiagram}
        options={cases.map(({ id, title }) => ({ value: id, label: title ?? id }))}
        onChange={setPicked}
      />
    </div>
  );
  return { hasCases: cases.length > 0, scenario, select, animated: isObject(doc?.animate) };
}

/** Local sheet exports of the open document, saved with its title. */
async function downloadDrawnExport(title: string, format: ExportFormat, control: ExportControl = {}): Promise<void> {
  const { file, text } = useDoc.getState();
  const { notify } = useUi.getState();
  const { label, ext } = FORMAT_INFO[format];
  if (!file) return;
  try {
    const page = shownPage();
    const scenario = FORMAT_INFO[format].animated ? control.scenario : undefined;
    const content = scenario === undefined ? undefined : currentFileDoc();
    const request = {
      ...(content && scenario !== undefined ? withCase(file, content, page, scenario) : { file, text }),
      ...(page === undefined ? {} : { page }),
      format,
      options: optionsFor({ ...loadChoice(), format }),
      ...(control.signal === undefined ? {} : { signal: control.signal }),
      ...(control.onProgress === undefined ? {} : { onProgress: control.onProgress }),
    };
    let blob: Blob;
    let scale: number | undefined;
    if (isMotionFormat(format)) {
      blob = await exportMotionBlob({ ...request, format });
    } else {
      const outcome = await exportLocally(request);
      blob = outcome.blob;
      scale = outcome.scale;
    }
    saveBlob(blob, `${title}${page ? `-${page}` : ''}${scenario === undefined ? '' : `-${slug(scenario, 'case')}`}.${ext}`);
    notify(scale === undefined ? TEXTS.downloaded(label) : panelTexts().export.scaledDown(scale));
  } catch (err) {
    if (isAbortError(err)) return;
    notify(TEXTS.failed(label, errorText(err)), 'bad');
  }
}

function unsupportedReason(format: ExportFormat, supported: ReadonlySet<ExportFormat> | undefined): string | undefined {
  if (supported === undefined || supported.has(format)) return undefined;
  return panelTexts().export.unsupportedFormat;
}

function ExportProgress({ label, share, onCancel }: { label: string; share?: number; onCancel?: () => void }) {
  return (
    <div role="status" className="flex flex-col gap-1 text-[11px] text-muted">
      <span>{TEXTS.exporting(label)}</span>
      <progress aria-label={TEXTS.exportingLabel(label)} max={1} value={share} className="h-1 w-full accent-action" />
      {onCancel && (
        <Button onClick={onCancel} className="self-start">
          {shellTexts().common.cancel}
        </Button>
      )}
    </div>
  );
}

interface BusyJob {
  label: string;
  share?: number;
  controller?: AbortController;
}

/**
 * Collaboration mode: the open document is exported from memory, and every format is drawn and encoded in the browser.
 */
function CloudExportMenu({ returnFocus }: ExportMenuProps) {
  const doc = useCloud((s) => s.current);
  const liveKind = useCurrentFile()?.kind;
  const kind = liveKind ?? doc?.kind;
  const formats = cloudExportsFor(kind);
  const { hasCases, scenario, select, animated } = useCaseChoice();
  const moving = animated || hasCases;
  const drawn: readonly DrawnExport[] = [...DRAWN_FORMATS, ...(moving ? ANIMATED_FORMATS : [])];
  const popup = usePopup('export');
  const { open, close } = popup;
  const supported = useSupportedFormats(open);
  const file = useDoc((s) => s.file);
  const text = useDoc((s) => s.text);
  useDoc((s) => s.page);
  useEffect(() => {
    if (open) prefetchFonts();
  }, [open]);
  const print = usePreparedPrint(open, {
    file,
    text,
    page: shownPage(),
    options: optionsFor({ ...loadChoice(), format: 'pdf' }),
  });
  const [busy, setBusy] = useState<BusyJob>();
  const run = (label: string, work: (control: ExportControl) => Promise<void>, cancellable = false): void => {
    const controller = cancellable ? new AbortController() : undefined;
    setBusy({ label, ...(controller === undefined ? {} : { share: 0, controller }) });
    const control: ExportControl = {
      ...(scenario === undefined ? {} : { scenario }),
      ...(controller === undefined ? {} : { signal: controller.signal }),
      ...(cancellable
        ? {
            onProgress: (share: number): void => {
              setBusy((current) => (current !== undefined && current.controller === controller ? { ...current, share } : current));
            },
          }
        : {}),
    };
    void work(control).finally(() => {
      setBusy(undefined);
      close();
    });
  };
  const printNow = (): void => {
    try {
      print.print();
    } catch (err) {
      useUi.getState().notify(errorText(err), 'bad');
      return;
    }
    close();
  };
  const printLabel = print.ready || print.error ? panelTexts().export.print : panelTexts().export.printPreparing;
  return (
    <ExportPanel popup={popup} disabled={!doc} returnFocus={returnFocus}>
      <p className="m-0 text-[11px] text-muted">{TEXTS.cloudHint}</p>
      {formats.length === 1 && <p className="m-0 text-[11px] text-muted">{TEXTS.jsonOnly}</p>}
      <div className="grid grid-cols-1 gap-1.5">
        {doc &&
          formats.map((format) => (
            <Button key={format} disabled={busy !== undefined} className="w-full min-w-0" onClick={() => run(CLOUD_EXPORT_LABEL[format], () => downloadCloudExport(doc.title, format))}>
              {TEXTS.download(CLOUD_EXPORT_LABEL[format])}
            </Button>
          ))}
        {doc &&
          drawn.map((format) => {
            const reason = unsupportedReason(format, supported);
            return (
              <Fragment key={format}>
                {format === ANIMATED_FORMATS[0] && select}
                <Button
                  disabled={busy !== undefined || reason !== undefined}
                  title={reason}
                  className="w-full min-w-0"
                  onClick={() => run(FORMAT_INFO[format].label, (control) => downloadDrawnExport(doc.title, format, control), isMotionFormat(format))}
                >
                  {TEXTS.download(FORMAT_INFO[format].label)}
                </Button>
              </Fragment>
            );
          })}
        {doc && (
          <Button disabled={busy !== undefined || !print.ready} className="w-full min-w-0" onClick={printNow}>
            {printLabel}
          </Button>
        )}
      </div>
      {doc && print.error && (
        <p role="alert" className="m-0 text-[11px] text-risk">
          {TEXTS.failed(panelTexts().export.print, print.error)}
        </p>
      )}
      {busy !== undefined && (
        <ExportProgress
          label={busy.label}
          {...(busy.share === undefined ? {} : { share: busy.share })}
          {...(busy.controller === undefined ? {} : { onCancel: () => busy.controller?.abort() })}
        />
      )}
    </ExportPanel>
  );
}

function FileExportMenu({ returnFocus }: ExportMenuProps) {
  const file = useCurrentFile();
  const meta = usePreview((s) => s.meta);
  const er = file?.kind === 'er' || meta?.kind === 'er';
  const popup = usePopup('export');
  const { open, close } = popup;
  const [choice, setChoice] = useState<ExportChoice>(loadChoice);
  const [dialect, setDialect] = useState<SqlDialect>(loadSqlDialect);
  const [motion, setMotion] = useState<MotionChoice>('flow');
  const { scenario, select } = useCaseChoice();
  const [busy, setBusy] = useState<{ label: string; share: number; controller: AbortController }>();
  const supported = useSupportedFormats(open);
  const dialectId = useId();
  const text = useDoc((s) => s.text);
  useDoc((s) => s.page);
  useEffect(() => {
    if (open) prefetchFonts();
  }, [open]);

  const format: ExportFormat = supported === undefined || supported.has(choice.format) ? choice.format : 'png';
  const active: ExportChoice = { ...choice, format };
  const info = FORMAT_INFO[format];
  const motionPreset = info.animated && motion !== 'flow' ? motion : undefined;
  const preview = useExportPreview(open, active);
  const print = usePreparedPrint(open, {
    file: file?.path,
    text,
    page: shownPage(),
    options: optionsFor({ ...choice, format: 'pdf' }),
  });

  const update = (patch: Partial<ExportChoice>): void =>
    setChoice((current) => {
      const next = { ...current, ...patch };
      saveChoice(next);
      return next;
    });

  const updateDialect = (value: string): void => {
    const next = SqlDialectSchema.parse(value);
    setDialect(next);
    saveSqlDialect(next);
  };

  const run = (work: () => Promise<void>): void => {
    close();
    void work();
  };

  const played: ExportControl = scenario === undefined ? {} : { scenario };

  const runMotion = (label: string, work: (control: ExportControl) => Promise<void>): void => {
    const controller = new AbortController();
    setBusy({ label, share: 0, controller });
    const control: ExportControl = {
      ...played,
      signal: controller.signal,
      onProgress: (share: number): void => {
        setBusy((current) => (current?.controller === controller ? { ...current, share } : current));
      },
    };
    void work(control).finally(() => {
      setBusy((current) => (current?.controller === controller ? undefined : current));
      close();
    });
  };

  const printNow = (): void => {
    try {
      print.print();
    } catch (err) {
      useUi.getState().notify(errorText(err), 'bad');
      return;
    }
    close();
  };
  const printLabel = print.ready || print.error ? panelTexts().export.print : panelTexts().export.printPreparing;

  const unsupported = supported === undefined ? [] : EXPORT_FORMATS.filter((f) => !supported.has(f));
  const formatOptions = EXPORT_FORMATS.map((f) => {
    const reason = unsupportedReason(f, supported);
    return { value: f, label: FORMAT_INFO[f].label, ...(reason === undefined ? {} : { disabled: true, reason }) };
  });

  return (
    <ExportPanel popup={popup} disabled={!file} returnFocus={returnFocus}>
      <Segmented label={shellTexts().common.format} value={format} options={formatOptions} onChange={(f) => update({ format: f })} />
      {unsupported.length > 0 && (
        <p className="m-0 text-[10px] text-muted">
          {panelTexts().export.unsupportedFormats(unsupported.map((f) => FORMAT_INFO[f].label).join(', '))}
        </p>
      )}
      <Segmented label={TEXTS.scale} value={choice.scale} disabled={!info.scale} options={EXPORT_SCALES.map((s) => ({ value: s, label: `${s}×` }))} onChange={(s) => update({ scale: s })} />
      <Segmented
        label={TEXTS.background}
        value={info.transparent ? choice.background : 'solid'}
        disabled={!info.transparent}
        options={EXPORT_BACKGROUNDS.map((b) => ({ value: b, label: BACKGROUND_LABELS[b] }))}
        onChange={(b) => update({ background: b })}
      />
      <Segmented label={shellTexts().common.theme} value={choice.theme} options={EXPORT_THEMES.map((t) => ({ value: t, label: THEME_LABELS[t] }))} onChange={(t) => update({ theme: t })} />
      {info.animated && (
        <Segmented
          label={TEXTS.motion}
          value={motion}
          options={[{ value: 'flow', label: TEXTS.asDiagram }, ...MOTION_PRESETS.map((p) => ({ value: p, label: MOTION_LABELS[p] }))]}
          onChange={setMotion}
        />
      )}
      {info.animated && select}
      <Thumbnail {...preview} />
      <div className="flex gap-1.5">
        <Button
          variant="primary"
          className="flex-1"
          disabled={busy !== undefined}
          onClick={() => {
            if (isMotionFormat(format)) runMotion(info.label, (control) => downloadExport(active, motionPreset, control));
            else run(() => downloadExport(active, motionPreset, played));
          }}
        >
          {TEXTS.download(info.label)}
        </Button>
        <Button disabled={busy !== undefined} onClick={() => run(() => copyExportPng(active))}>
          {TEXTS.copyPng}
        </Button>
      </div>
      {busy !== undefined && <ExportProgress label={busy.label} share={busy.share} onCancel={() => busy.controller.abort()} />}
      <Button className="w-full" disabled={busy !== undefined || !print.ready} onClick={printNow}>
        {printLabel}
      </Button>
      {print.error && (
        <p role="alert" className="m-0 text-[11px] text-risk">
          {TEXTS.failed(panelTexts().export.print, print.error)}
        </p>
      )}
      <div role="separator" className="h-px bg-line" />
      <span className="text-[10px] font-bold tracking-[.08em] text-muted uppercase">{TEXTS.toMermaid}</span>
      <div className="flex gap-1.5">
        <Button className="flex-1" onClick={() => run(copyMermaid)}>
          {TEXTS.copyMermaid}
        </Button>
        <Button className="flex-1" onClick={() => run(downloadMermaid)}>
          {TEXTS.download('.mmd')}
        </Button>
      </div>
      {er && (
        <>
          <div role="separator" className="h-px bg-line" />
          <span className="text-[10px] font-bold tracking-[.08em] text-muted uppercase">{TEXTS.toSql}</span>
          <div className="flex flex-col gap-1">
            <label htmlFor={dialectId} className="text-[10px] font-bold tracking-[.08em] text-muted uppercase">
              {TEXTS.dialect}
            </label>
            <Select
              id={dialectId}
              value={dialect}
              options={SQL_DIALECTS.map((d) => ({ value: d, label: SQL_DIALECT_LABELS[d] }))}
              onChange={updateDialect}
            />
          </div>
          <div className="flex gap-1.5">
            <Button className="flex-1" onClick={() => run(() => copySql(dialect))}>
              {TEXTS.copySql}
            </Button>
            <Button className="flex-1" onClick={() => run(() => downloadSql(dialect))}>
              {TEXTS.download('.sql')}
            </Button>
          </div>
        </>
      )}
    </ExportPanel>
  );
}

/** Stays mounted while closed, so a running export keeps its progress. */
export function ExportMenu(props: ExportMenuProps) {
  return useCollab() ? <CloudExportMenu {...props} /> : <FileExportMenu {...props} />;
}
