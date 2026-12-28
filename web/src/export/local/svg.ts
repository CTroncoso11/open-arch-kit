import { drawing } from '../../drawing/index';
import type { ExportOutcome, LocalExport } from './types';

/** Exports SVG or animated SVG with the drawing worker's standalone SVG. */
export async function exportSvg(request: LocalExport): Promise<ExportOutcome> {
  const result = await drawing.sheet(
    {
      file: request.file,
      text: request.text,
      ...(request.page === undefined ? {} : { page: request.page }),
      format: request.format,
      options: request.options,
    },
    request.signal,
  );
  return { blob: new Blob([result.svg], { type: 'image/svg+xml' }), ...(result.timeline ? { timeline: result.timeline } : {}) };
}
