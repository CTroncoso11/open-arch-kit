import { resolverOf, RefError, type RefBase } from './diagram-ref.js';
import { convertTo, type ConvertTarget } from './convert-to.js';
import type { SqlDialect } from './convert/to-sql/dialects.js';
import { HttpError, SpecError, isTooDeep } from 'oak-format/engine/failure.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { diagramMeta, type PreviewMeta } from './live-meta.js';
import { isPagesInput, renderPage, type BeforeDrawing } from './live-pages.js';
import { nameFrom } from 'oak-format/engine/names.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { readDiagram, type LookIssue } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { movingAlone } from './scene/alone.js';
import { SourceError, formatOf, loadSource, sourceFormat, type LoadedSource, type SourceFormat } from './source.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';

export interface SourceRequest {
  file: string;
  text: string;
  page?: string;
  /** Without what never stops in it, for the small images of a file. */
  still?: true;
  /** One that is too big is not drawn: `BigDrawingError` says why. */
  holdsBig?: true;
}

/** The drawing can be made, but it is so big that somebody has to ask for it. */
export class BigDrawingError extends Error {}

const holdBig: BeforeDrawing = (notices) => {
  const big = notices.find(({ isSize }) => isSize);
  if (big) throw new BigDrawingError(big.message);
};

export interface SourceDrawing {
  html: string;
  meta: PreviewMeta;
  /** The drawing without what never stops in it, made for the editor. */
  drawn?: RenderedDiagram;
}

function read(abs: string, text: string): LoadedSource {
  const format = formatOf(abs);
  if (!format) throw new HttpError(400, serverTexts().live.unsupportedFile);
  return loadSource(text, format);
}

export function load(abs: string, text: string): LoadedSource {
  const loaded = read(abs, text);
  if (loaded.errors.length > 0) throw new SpecError(loaded.errors);
  return loaded;
}

async function placed<T>(work: () => Promise<T>, source: () => LoadedSource): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof SpecError || err instanceof HttpError || err instanceof BigDrawingError) throw err;
    if (isTooDeep(err)) throw err;
    if (err instanceof RefError) throw new HttpError(400, err.message);
    if (err instanceof SourceError) throw new HttpError(422, err.message);
    throw new SpecError(source().diagnose(err));
  }
}

/** Runs `work` on the loaded source; spec errors come back placed on source lines. */
export async function guarded<T>(abs: string, text: string, work: (data: unknown) => Promise<T>): Promise<T> {
  const loaded = load(abs, text);
  return placed(() => work(loaded.data), () => loaded);
}

/** One page of a pages document (`page` id, else the first), or the diagram itself. */
export async function diagramOf(
  refs: RefBase,
  abs: string,
  data: unknown,
  page: string | null | undefined,
  editor: boolean,
  before: BeforeDrawing = () => undefined,
): Promise<{ spec: DiagramSpec; rendered: RenderedDiagram; name: string; notices: LookIssue[] }> {
  if (isPagesInput(data)) {
    const out = await renderPage(data, page, resolverOf(refs), editor, before);
    return { ...out, name: `${nameFrom(abs)}-${out.page.id}` };
  }
  const { spec, notices } = readDiagram(data);
  before(notices);
  return { spec, rendered: await renderDiagram(spec, { editor }), name: nameFrom(abs), notices };
}

async function drawData(req: SourceRequest, refs: RefBase, data: unknown): Promise<SourceDrawing> {
  const { spec, rendered, notices } = await diagramOf(refs, req.file, data, req.page, true, req.holdsBig ? holdBig : undefined);
  return { html: diagramPageHtml(spec, req.still ? rendered : movingAlone(spec, rendered)), meta: diagramMeta(spec, rendered, notices), drawn: rendered };
}

export const drawSource = (req: SourceRequest, refs: RefBase): Promise<SourceDrawing> => guarded(req.file, req.text, (data) => drawData(req, refs, data));

/** Draws what somebody already read of the text, which is read again only to say where an error is. */
export const drawRead = (req: SourceRequest, refs: RefBase, data: unknown): Promise<SourceDrawing> => placed(() => drawData(req, refs, data), () => read(req.file, req.text));

export function sheetOf(req: SourceRequest, refs: RefBase, editor: boolean): Promise<{ spec: DiagramSpec; rendered: RenderedDiagram; name: string }> {
  return guarded(req.file, req.text, (data) => diagramOf(refs, req.file, data, req.page, editor));
}

export function convertSource(req: { text: string; file?: string; from?: SourceFormat; to: ConvertTarget; dialect?: SqlDialect }): {
  text: string;
  losses: string[];
  from: SourceFormat;
} {
  const from = req.from ?? sourceFormat(req.text, req.file);
  const loaded = loadSource(req.text, from);
  if (loaded.errors.length > 0) throw new SpecError(loaded.errors);
  const out = convertTo(
    loaded.data,
    req.to,
    (work) => {
      try {
        return work(loaded.data);
      } catch (err) {
        throw new SpecError(loaded.diagnose(err));
      }
    },
    req.dialect === undefined ? undefined : { dialect: req.dialect },
  );
  return { text: out.text, losses: [...loaded.losses, ...out.losses], from };
}
