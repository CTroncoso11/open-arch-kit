import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { exportMermaid } from './convert/to-mermaid/index.js';
import type { ConvertTarget } from './convert/targets.js';
import { DEFAULT_SQL_DIALECT, type SqlDialect } from './convert/to-sql/dialects.js';
import { sqlOnlyErMessage, toSql } from './convert/to-sql/index.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { UnsupportedConversionError, toOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { isPagesInput } from 'oak-format/engine/types.js';

export type { ConvertTarget };

/** Writes spec input as JSON, .oak text, Mermaid or SQL; `check` validates (placing errors on source lines) when a parsed spec is needed. */
export function convertTo(
  data: unknown,
  to: ConvertTarget,
  check: <T>(work: (data: unknown) => T) => T = (work) => work(data),
  opts: { dialect?: SqlDialect } = {},
): { text: string; losses: string[] } {
  if (to === 'json') return { text: JSON.stringify(data, null, 2) + '\n', losses: [] };
  if (to === 'oak') return { text: toOak(data), losses: [] };
  if (to === 'sql') {
    if (!isObject(data) || data.type !== 'er') throw new UnsupportedConversionError(sqlOnlyErMessage());
    const spec = check(parseDiagram);
    if (spec.type !== 'er') throw new UnsupportedConversionError(sqlOnlyErMessage());
    return toSql(spec, opts.dialect ?? DEFAULT_SQL_DIALECT);
  }
  if (isPagesInput(data)) throw new UnsupportedConversionError(dslTexts().files.mermaidPages);
  return exportMermaid(check(parseDiagram), isObject(data) ? data : undefined);
}
