import type { ExportFormat } from '../../api/schemas';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { ExportOptions } from '../../../../src/export-options.ts';

export type ExportScale = 1 | 2 | 3;

export interface ExportOutcome {
  blob: Blob;
  /** The scale used, when the browser could not make an image as large as the one asked for. */
  scale?: ExportScale;
  /** What an animated SVG plays. */
  timeline?: PlayedTimeline;
}

export interface LocalExport {
  file: string;
  text: string;
  page?: string;
  format: ExportFormat;
  options: ExportOptions;
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
}
