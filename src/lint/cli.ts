import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { formatError } from 'oak-format/engine/names.js';
import { isLang } from 'oak-format/engine/i18n/lang.js';
import type { Report } from 'oak-format/engine/visual-lint/types.js';
import { lintTexts } from '../i18n/lint.js';
import { speakIn } from '../i18n/request-lang.js';
import { baselineFile, readBaseline, withBaseline, writeBaseline } from './baseline.js';
import { ProfileSchema, RuleSchema, ThemesSchema, WidthsSchema, configFor, lintOptions, type Asked } from './config.js';
import { diffLines } from './diff.js';
import { ENGINE, type LintEngine } from './engine.js';
import { diagramFiles, lintFormat } from './files.js';
import { writeFix } from './fix.js';
import { reportLines, statusOf, summaryLine } from './format.js';

export const EXIT = { pass: 0, fail: 1, invalid: 2, incomplete: 3 } as const;

export interface LintIo {
  out: (text: string) => void;
  err: (text: string) => void;
}

const CONSOLE: LintIo = { out: (text) => console.log(text), err: (text) => console.error(text) };

const OPTIONS = {
  profile: { type: 'string' },
  format: { type: 'string' },
  themes: { type: 'string' },
  widths: { type: 'string' },
  rules: { type: 'string' },
  skip: { type: 'string' },
  baseline: { type: 'string' },
  'write-baseline': { type: 'string' },
  fix: { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
  'manual-routes': { type: 'boolean', default: false },
  lang: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

function readArgs(argv: readonly string[]) {
  try {
    return parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new Error(`${lintTexts().badOption(formatError(err))}\n\n${lintTexts().usage}`);
  }
}

type Values = ReturnType<typeof readArgs>['values'];

function flag<T>(name: string, value: unknown, schema: z.ZodType<T>, allowed: string): T {
  const read = schema.safeParse(value);
  if (read.success) return read.data;
  const custom = read.error.issues.find((issue) => issue.code === 'custom');
  throw new Error(custom ? custom.message : lintTexts().badValue(name, String(value), allowed));
}

const listOf = (value: string): string[] => value.split(',').map((item) => item.trim()).filter((item) => item !== '');

function askedOf(values: Values): Asked {
  if (values.rules !== undefined && values.skip !== undefined) throw new Error(lintTexts().rulesAndSkip);
  const { profile, themes, widths, rules, skip } = values;
  const ruleList = (name: string, value: string) => flag(name, listOf(value), z.array(RuleSchema).min(1), 'R02,G04');
  return {
    ...(profile === undefined ? {} : { profile: flag('--profile', profile, ProfileSchema, 'draft, standard, presentation, strict') }),
    ...(themes === undefined ? {} : { themes: flag('--themes', listOf(themes), ThemesSchema, 'light, dark, print') }),
    ...(widths === undefined ? {} : { widths: flag('--widths', listOf(widths).map(Number), WidthsSchema, lintTexts().positiveNumbers) }),
    ...(rules === undefined ? {} : { rules: ruleList('--rules', rules) }),
    ...(skip === undefined ? {} : { skip: ruleList('--skip', skip) }),
  };
}

interface Done {
  file: string;
  report: Report;
  /** What `--fix` did or would do. */
  fix?: { applied: boolean; changed: string[]; left: number; manual: number; diff: string };
}

async function lintFile(file: string, asked: Asked, values: Values, engine: LintEngine): Promise<Done> {
  const format = lintFormat(file) ?? 'oak';
  const options = { ...lintOptions(configFor(file), asked), uri: file, format };
  const text = readFileSync(file, 'utf8');
  if (!values.fix) return { file, report: await engine.lint(text, options) };
  const result = await engine.fix(text, { ...options, preserveManualRoutes: !values['manual-routes'] });
  const applied = !values['dry-run'] && (await writeFix(file, result, engine));
  const diff = result.patch ? diffLines(text, result.text) : '';
  return { file, report: applied ? result.after : result.before, fix: { applied, changed: result.changed, left: result.left.length, manual: result.left.filter(({ reason }) => reason === 'manual').length, diff } };
}

function fixLines({ file, fix }: Done): string[] {
  const t = lintTexts();
  if (!fix) return [];
  const manual = fix.manual > 0 ? [t.manual(file, fix.manual)] : [];
  if (fix.diff === '') return manual.length > 0 ? manual : [t.nothingToFix(file)];
  return [...(fix.applied ? [t.fixed(file, fix.changed.join(', '))] : [t.diffTitle(file), fix.diff]), ...(fix.left > 0 ? [t.left(fix.left)] : []), ...manual];
}

async function run(values: Values, inputs: string[], io: LintIo, engine: LintEngine): Promise<number> {
  const t = lintTexts();
  if (inputs.length === 0) throw new Error(`${t.noInput}\n\n${t.usage}`);
  const format = flag('--format', values.format ?? 'text', z.enum(['text', 'json']), 'text, json');
  if (values['dry-run'] && !values.fix) throw new Error(t.dryRunAlone);
  const asked = askedOf(values);
  const files = diagramFiles(inputs);
  // Read before any file is changed: a wrong baseline or config stops the run whole.
  const known = values.baseline === undefined ? undefined : { path: values.baseline, data: readBaseline(values.baseline) };
  for (const file of files) configFor(file);
  let done: Done[] = [];
  for (const file of files) done.push(await lintFile(file, asked, values, engine));
  const judge = (path: string, data: ReturnType<typeof readBaseline>) => done.map((each) => ({ ...each, report: withBaseline(each.report, each.file, data, path) }));
  if (known) done = judge(known.path, known.data);
  const target = values['write-baseline'];
  if (target !== undefined) {
    const made = baselineFile(target, done);
    writeBaseline(target, made);
    done = judge(target, made);
    io.err(t.wroteBaseline(target));
  }
  const reports = done.map(({ report }) => report);
  if (format === 'json') {
    const all = done.map(({ file, report, fix }) => ({ file, ...report, ...(fix ? { fix } : {}) }));
    io.out(JSON.stringify(all.length === 1 ? all[0] : { status: statusOf(reports), files: all }, null, 2));
  } else {
    for (const line of done.flatMap((each) => [...reportLines(each.file, each.report), ...fixLines(each)])) io.out(line);
    io.out(summaryLine(reports));
  }
  return EXIT[statusOf(reports)];
}

/** `lint` with its own options. It returns the exit code and throws nothing. */
export async function runLint(argv: readonly string[], io: LintIo = CONSOLE, engine: LintEngine = ENGINE): Promise<number> {
  const written = argv.indexOf('--lang');
  const lang = written < 0 ? argv.find((a) => a.startsWith('--lang='))?.slice(7) : argv[written + 1];
  return speakIn(isLang(lang) ? lang : 'es', async () => {
    try {
      const { values, positionals } = readArgs(argv);
      if (values.help) {
        io.out(lintTexts().usage);
        return EXIT.pass;
      }
      if (values.lang !== undefined && !isLang(values.lang)) throw new Error(lintTexts().badValue('--lang', values.lang, 'es, en'));
      return await run(values, positionals, io, engine);
    } catch (err) {
      io.err(formatError(err));
      return EXIT.invalid;
    }
  });
}
