import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { formatError } from 'oak-format/engine/names.js';
import { againstBaseline, baselineOf, type Baseline } from 'oak-format/engine/visual-lint/report.js';
import { PROFILES, SCHEMA, type Report } from 'oak-format/engine/visual-lint/types.js';
import { lintTexts } from '../i18n/lint.js';

/** One file for all the diagrams of a run: each one by its path from the folder of the baseline, so it can be moved with them. */
const FileSchema = z.strictObject({
  schema: z.string(),
  profile: z.enum(PROFILES),
  files: z.record(z.string(), z.array(z.strictObject({ key: z.string(), value: z.number().nullable(), operator: z.string() }))),
});

export type BaselineFile = z.infer<typeof FileSchema>;

const nameIn = (baselinePath: string, file: string): string => relative(dirname(resolve(baselinePath)), resolve(file)).split(sep).join('/');

export function readBaseline(path: string): BaselineFile {
  try {
    return FileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (err) {
    throw new Error(lintTexts().badBaseline(path, formatError(err)));
  }
}

/** The report where what was there, and is not worse, does not block. */
export function withBaseline(report: Report, file: string, baseline: BaselineFile, path: string): Report {
  const own: Baseline = { schema: baseline.schema as Baseline['schema'], profile: baseline.profile, findings: baseline.files[nameIn(path, file)] ?? [] };
  const known = againstBaseline(report, own);
  if (!known) throw new Error(lintTexts().staleBaseline(path));
  return known;
}

export function baselineFile(path: string, reports: readonly { file: string; report: Report }[]): BaselineFile {
  const files = Object.fromEntries(reports.map(({ file, report }) => [nameIn(path, file), baselineOf(report).findings]));
  return { schema: SCHEMA, profile: reports[0]?.report.profile ?? 'standard', files };
}

export function writeBaseline(path: string, baseline: BaselineFile): void {
  writeFileSync(path, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
}
