import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { StalePatchError } from 'oak-format/engine/visual-lint/fixes.js';
import { revisionOf } from 'oak-format/engine/visual-lint/lint.js';
import type { Finding, Report } from 'oak-format/engine/visual-lint/types.js';
import { lintTexts } from '../i18n/lint.js';
import { ProfileSchema, RuleSchema, ThemesSchema, WidthsSchema, configFor, lintOptions, type Asked } from '../lint/config.js';
import { diffLines } from '../lint/diff.js';
import { ENGINE, type LintEngine } from '../lint/engine.js';
import { lintFormat } from '../lint/files.js';
import { writeFix } from '../lint/fix.js';
import { inlineFormat } from './all-problems.js';
import { READS } from './annotations.js';
import { attempt, ok } from './result.js';

/** The same rule as the other tools that touch files: a file of this computer goes by its absolute path. */
const Path = z.string().min(1).refine(isAbsolute, { message: 'must be an absolute path' });

const Shape = {
  path: Path.optional().describe('Absolute path of a .oak or .json.'),
  text: z.string().optional().describe('.oak or JSON content, instead of path.'),
  profile: ProfileSchema.optional().describe('Default standard.'),
  themes: ThemesSchema.optional(),
  widths: WidthsSchema.optional().describe('Widths in px where it is seen.'),
  rules: z.array(z.string()).optional().describe('Only these rules, e.g. ["G04"].'),
};

interface Args {
  path?: string;
  text?: string;
  profile?: Asked['profile'];
  themes?: Asked['themes'];
  widths?: number[];
  rules?: string[];
}

async function diagramOf({ path, text, profile, themes, widths, rules }: Args) {
  if ((path === undefined) === (text === undefined)) throw new Error(lintTexts().needsSource);
  const content = text ?? (await readFile(path ?? '', 'utf8'));
  const format = path === undefined ? inlineFormat(content) : lintFormat(path);
  if (format !== 'oak' && format !== 'json') throw new Error(lintTexts().notEditable);
  const asked: Asked = {
    ...(profile ? { profile } : {}),
    ...(themes ? { themes } : {}),
    ...(widths ? { widths } : {}),
    ...(rules ? { rules: rules.map((name) => RuleSchema.parse(name)) } : {}),
  };
  return { content, options: { ...lintOptions(configFor(path), asked), format, ...(path === undefined ? {} : { uri: path }) } as const };
}

const brief = ({ key, id, rule, severity, blocking, subject, source, measurement, suppressed }: Finding) => ({
  key,
  id,
  rule,
  severity,
  blocking,
  subject,
  ...(source ? { line: source.line, col: source.col } : {}),
  measurement,
  ...(suppressed ? { suppressed } : {}),
});

const totals = ({ status, score, findings }: Report) => ({ status, score, findings: findings.length, blocking: findings.filter((f) => f.blocking).length });

export function registerLintTools(server: McpServer, engine: LintEngine = ENGINE): void {
  server.registerTool(
    'diagram_lint',
    {
      title: 'Check the drawing',
      description: 'Looks at the finished drawing and reports what looks wrong (overlaps, crossings, small text, contrast…), with line and rule. Changes nothing. Returns {revision, profile, status, score, findings, blocking, valid, complete, shown, coverage, pending, list}; each item of list has key, rule, severity, subject, line and measurement.',
      inputSchema: { ...Shape, maxFindings: z.number().int().min(1).optional().describe('How many to return (default 50); findings gives the total anyway.') },
      annotations: READS,
    },
    (args) =>
      attempt(async () => {
        const { content, options } = await diagramOf(args);
        const report = await engine.lint(content, options);
        const shown = report.findings.slice(0, args.maxFindings ?? 50).map(brief);
        const { revision, profile, valid, complete, pending, coverage } = report;
        return ok({ revision, profile, ...totals(report), valid, complete, shown: shown.length, coverage, pending, list: shown });
      }),
  );

  server.registerTool(
    'diagram_autofix',
    {
      title: 'Fix the drawing',
      description:
        'Proposes fixes for what diagram_lint reports. mode "preview" returns the change (diff), before and after, and patchId; "apply" writes the file with that patchId and expectedRevision.',
      inputSchema: {
        ...Shape,
        mode: z.enum(['preview', 'apply']),
        expectedRevision: z.string().optional().describe('The revision of the preview.'),
        patchId: z.string().optional(),
        findingIds: z.array(z.string()).optional().describe('The keys to fix (default all).'),
        preserveManualRoutes: z.boolean().optional().describe('Do not move lines placed by hand (default true).'),
      },
    },
    (args) =>
      attempt(async () => {
        const { mode, path, expectedRevision, patchId, findingIds, preserveManualRoutes = true } = args;
        if (mode === 'apply' && (path === undefined || expectedRevision === undefined || patchId === undefined)) throw new Error(lintTexts().applyNeeds);
        const { content, options } = await diagramOf(args);
        if (expectedRevision !== undefined && expectedRevision !== revisionOf(content)) throw new Error(lintTexts().stale);
        const result = await engine.fix(content, { ...options, preserveManualRoutes, ...(findingIds ? { findings: findingIds } : {}) });
        const answer = {
          revision: result.revision,
          ...(result.patch ? { patchId: result.patch.id } : {}),
          changed: result.changed,
          before: totals(result.before),
          after: totals(result.after),
          left: result.left,
        };
        if (mode === 'preview') return ok({ ...answer, diff: result.patch ? diffLines(content, result.text) : '' });
        if (result.patch?.id !== patchId) throw new Error(lintTexts().stale);
        try {
          await writeFix(path ?? '', result, engine);
        } catch (err) {
          throw err instanceof StalePatchError ? new Error(lintTexts().stale) : err;
        }
        return ok({ ...answer, applied: true });
      }),
  );
}
