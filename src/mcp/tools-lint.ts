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
const Path = z.string().min(1).refine(isAbsolute, { message: 'debe ser una ruta absoluta' });

const Shape = {
  path: Path.optional().describe('Ruta absoluta de un .oak o .json.'),
  text: z.string().optional().describe('Contenido .oak o JSON, en lugar de path.'),
  profile: ProfileSchema.optional().describe('Default standard.'),
  themes: ThemesSchema.optional(),
  widths: WidthsSchema.optional().describe('Anchos en px donde se ve.'),
  rules: z.array(z.string()).optional().describe('Solo estas reglas, p. ej. ["G04"].'),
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

const brief = ({ key, id, rule, severity, blocking, subject, source, message, measurement, suppressed }: Finding) => ({
  key,
  id,
  rule,
  severity,
  blocking,
  subject,
  ...(source ? { line: source.line, col: source.col } : {}),
  message,
  measurement,
  ...(suppressed ? { suppressed } : {}),
});

const totals = ({ status, score, findings }: Report) => ({ status, score, findings: findings.length, blocking: findings.filter((f) => f.blocking).length });

export function registerLintTools(server: McpServer, engine: LintEngine = ENGINE): void {
  server.registerTool(
    'diagram_lint',
    {
      title: 'Revisar el dibujo',
      description: 'Mira el dibujo terminado y dice lo que se ve mal (solapes, cruces, texto chico, contraste…), con línea y regla. No cambia nada.',
      inputSchema: { ...Shape, maxFindings: z.number().int().min(1).optional().describe('Cuántos devolver (default 50); el total se dice igual.') },
      annotations: READS,
    },
    (args) =>
      attempt(async () => {
        const { content, options } = await diagramOf(args);
        const report = await engine.lint(content, options);
        const shown = report.findings.slice(0, args.maxFindings ?? 50).map(brief);
        const { revision, profile, valid, complete, pending, coverage } = report;
        return ok(JSON.stringify({ revision, profile, ...totals(report), valid, complete, shown: shown.length, coverage, pending, list: shown }));
      }),
  );

  server.registerTool(
    'diagram_autofix',
    {
      title: 'Arreglar el dibujo',
      description:
        'Propone arreglos a lo que dice diagram_lint. mode "preview" devuelve el cambio, el antes y el después, y patchId; "apply" escribe el archivo con ese patchId y expectedRevision.',
      inputSchema: {
        ...Shape,
        mode: z.enum(['preview', 'apply']),
        expectedRevision: z.string().optional().describe('La revision de la vista previa.'),
        patchId: z.string().optional(),
        findingIds: z.array(z.string()).optional().describe('Los key a arreglar (default todos).'),
        preserveManualRoutes: z.boolean().optional().describe('No mover líneas puestas a mano (default true).'),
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
        if (mode === 'preview') return ok(JSON.stringify({ ...answer, diff: result.patch ? diffLines(content, result.text) : '' }));
        if (result.patch?.id !== patchId) throw new Error(lintTexts().stale);
        try {
          await writeFix(path ?? '', result, engine);
        } catch (err) {
          throw err instanceof StalePatchError ? new Error(lintTexts().stale) : err;
        }
        return ok(JSON.stringify({ ...answer, applied: true }));
      }),
  );
}
