import { z } from 'zod';
import { CONVERT_TARGETS } from './convert/targets.js';
import { SQL_DIALECTS, SqlDialectSchema, type SqlDialect } from './convert/to-sql/dialects.js';
import { RENDER_FORMATS, type ExportOptions, type RenderFormat } from './export-options.js';
import type { DbSource } from './db-introspect.js';
import type { DiscoverOptions } from './discover/index.js';
import { convertTexts } from './i18n/convert.js';
import { DRAW_LANGS, type DrawLang } from 'oak-format/engine/model/kinds.js';
import { MOTION_PRESETS } from 'oak-format/engine/motion/index.js';
import { EXPORT_BACKGROUNDS, EXPORT_THEMES } from 'oak-format/engine/theme.js';

export const ConvertTargetSchema = z.enum(CONVERT_TARGETS);
const DepthSchema = z.enum(['packages', 'modules']);
const LookSchema = z.object({
  theme: z.enum(EXPORT_THEMES).optional(),
  background: z.enum(EXPORT_BACKGROUNDS).optional(),
  scale: z.coerce.number().int().min(1).max(3).optional(),
  motion: z.enum(MOTION_PRESETS, { error: ({ input }) => `Movimiento desconocido: ${String(input)}. Usa ${MOTION_PRESETS.join(', ')}.` }).optional(),
  scenario: z.string().min(1).optional(),
});

/** The command-line values the render, discover and drift commands read. */
interface CommandValues {
  scenario?: string;
  formats?: string;
  theme?: string;
  background?: string;
  scale?: string;
  motion?: string;
  depth?: string;
  'max-files'?: string;
  lang?: string;
  url?: string;
  'url-env'?: string;
  sqlite?: string;
  dialect?: string;
  schema?: string[];
  tables?: string;
  full?: boolean;
}

const isRenderFormat = (v: string): v is RenderFormat => (RENDER_FORMATS as readonly string[]).includes(v);

export function toFormats(value: string | undefined): RenderFormat[] {
  if (!value) return ['svg', 'png'];
  const list = value.split(',').map((v) => v.trim());
  const bad = list.filter((v) => !isRenderFormat(v));
  if (bad.length > 0) throw new Error(`Formato desconocido: ${bad.join(', ')}. Usa ${RENDER_FORMATS.join(', ')}.`);
  return list.filter(isRenderFormat);
}

export const lookOf = (values: CommandValues): ExportOptions =>
  LookSchema.parse({ theme: values.theme, background: values.background, scale: values.scale, motion: values.motion, scenario: values.scenario });

export const langOf = (values: CommandValues): DrawLang | undefined => z.enum(DRAW_LANGS).optional().parse(values.lang);

/** A wrong number would read no file at all, and a diagram updated from that loses everything. */
export function maxFilesOf(value: string): number {
  const files = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(files) || files < 1) throw new Error(convertTexts().scan.maxFiles(value));
  return files;
}

export const scanOf = (values: CommandValues): DiscoverOptions => ({
  ...(values.depth ? { depth: DepthSchema.parse(values.depth) } : {}),
  ...(values['max-files'] !== undefined && { maxFiles: maxFilesOf(values['max-files']) }),
});

function sqlDialectOf(value: string | undefined): SqlDialect | undefined {
  if (value === undefined) return undefined;
  const parsed = SqlDialectSchema.safeParse(value);
  if (!parsed.success) throw new Error(`Dialecto SQL desconocido: ${value}. Usa ${SQL_DIALECTS.join(', ')}.`);
  return parsed.data;
}

function listOf(values: readonly string[] | undefined): string[] | undefined {
  if (values === undefined) return undefined;
  const items = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return items.length === 0 ? undefined : [...new Set(items)];
}

export function dbSourceOf(values: CommandValues): DbSource {
  const sources = [values.url, values['url-env'], values.sqlite].filter((value) => value !== undefined).length;
  if (sources === 0) throw new Error('Indica una fuente: --url <url>, --url-env <VAR> o --sqlite <archivo>.');
  if (sources > 1) throw new Error('Usa solo una fuente: --url, --url-env o --sqlite.');
  const dialect = sqlDialectOf(values.dialect);
  const schemas = listOf(values.schema);
  const tables = listOf(values.tables !== undefined ? [values.tables] : undefined);
  return {
    ...(values.url !== undefined && { url: values.url }),
    ...(values['url-env'] !== undefined && { urlEnv: values['url-env'] }),
    ...(values.sqlite !== undefined && { sqlitePath: values.sqlite }),
    ...(dialect !== undefined && { dialect }),
    ...(schemas !== undefined && { schemas }),
    ...(tables !== undefined && { tables }),
    ...(values.full && { full: true }),
  };
}
