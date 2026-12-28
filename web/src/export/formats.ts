import { z } from 'zod';
import { DEFAULT_SQL_DIALECT, SqlDialectSchema, type SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import {
  EXPORT_BACKGROUNDS,
  EXPORT_FORMATS,
  EXPORT_SCALES,
  EXPORT_THEMES,
  type ExportBackground,
  type ExportFormat,
  type ExportOptions,
  type ExportTheme,
} from '../api/schemas';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

export interface FormatInfo {
  label: string;
  ext: string;
  /** Raster output: the scale (device pixel ratio) applies. */
  scale: boolean;
  /** Can keep a transparent background (video and PDF cannot). */
  transparent: boolean;
  /** Edges move: the preview shows the animated SVG. */
  animated: boolean;
}

export const FORMAT_INFO: Record<ExportFormat, FormatInfo> = {
  svg: { label: 'SVG', ext: 'svg', scale: false, transparent: true, animated: false },
  png: { label: 'PNG', ext: 'png', scale: true, transparent: true, animated: false },
  webp: { label: 'WebP', ext: 'webp', scale: true, transparent: true, animated: false },
  pdf: { label: 'PDF', ext: 'pdf', scale: false, transparent: false, animated: false },
  'svg-animated': { label: panelTexts().formats.svgAnimated, ext: 'svg', scale: false, transparent: true, animated: true },
  gif: { label: 'GIF', ext: 'gif', scale: true, transparent: true, animated: true },
  'webp-animated': { label: panelTexts().formats.webpAnimated, ext: 'webp', scale: true, transparent: true, animated: true },
  webm: { label: 'WebM', ext: 'webm', scale: true, transparent: false, animated: true },
  mp4: { label: 'MP4', ext: 'mp4', scale: true, transparent: false, animated: true },
};

export const THEME_LABELS: Record<ExportTheme, string> = panelTexts().formats.themes;
export const BACKGROUND_LABELS: Record<ExportBackground, string> = panelTexts().formats.backgrounds;

const ChoiceSchema = z.object({
  format: z.enum(EXPORT_FORMATS),
  scale: z.union([z.literal(EXPORT_SCALES[0]), z.literal(EXPORT_SCALES[1]), z.literal(EXPORT_SCALES[2])]),
  background: z.enum(EXPORT_BACKGROUNDS),
  theme: z.enum(EXPORT_THEMES),
});
export type ExportChoice = z.infer<typeof ChoiceSchema>;

export const DEFAULT_CHOICE: ExportChoice = { format: 'png', scale: 2, background: 'solid', theme: 'light' };

/** The export options for a choice: only what the format uses. */
export function optionsFor(choice: ExportChoice): ExportOptions {
  const info = FORMAT_INFO[choice.format];
  return {
    ...(info.scale ? { scale: choice.scale } : {}),
    background: info.transparent ? choice.background : 'solid',
    theme: choice.theme,
  };
}

/** The thumbnail is always an SVG: the animated one for formats that move. */
export const previewFormat = (format: ExportFormat): ExportFormat => (FORMAT_INFO[format].animated ? 'svg-animated' : 'svg');

const STORAGE_KEY = 'oak-export';

export function loadChoice(): ExportChoice {
  try {
    const parsed = ChoiceSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
    return parsed.success ? parsed.data : DEFAULT_CHOICE;
  } catch {
    return DEFAULT_CHOICE;
  }
}

export function saveChoice(choice: ExportChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    return;
  }
}

const SQL_DIALECT_STORAGE_KEY = 'oak-sql-dialect';

export function loadSqlDialect(): SqlDialect {
  try {
    const parsed = SqlDialectSchema.safeParse(JSON.parse(localStorage.getItem(SQL_DIALECT_STORAGE_KEY) ?? 'null'));
    return parsed.success ? parsed.data : DEFAULT_SQL_DIALECT;
  } catch {
    return DEFAULT_SQL_DIALECT;
  }
}

export function saveSqlDialect(dialect: SqlDialect): void {
  try {
    localStorage.setItem(SQL_DIALECT_STORAGE_KEY, JSON.stringify(dialect));
  } catch {
    return;
  }
}
