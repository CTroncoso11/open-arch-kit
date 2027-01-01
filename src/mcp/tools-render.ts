import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { MOTION_FORMATS, RENDER_FORMATS, exportDiagram } from '../api.js';
import { convertTo } from '../convert-to.js';
import { CONVERT_TARGETS } from '../convert/targets.js';
import { SqlDialectSchema } from '../convert/to-sql/dialects.js';
import { MOTION_PRESETS } from 'oak-format/engine/motion/index.js';
import { slug } from 'oak-format/engine/names.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { EXPORT_BACKGROUNDS, EXPORT_THEMES } from 'oak-format/engine/theme.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { registerValidateTool } from './tools-validate.js';
import { attempt, lostIn, ok, warningsOf } from './result.js';
import { SpecSource, source } from './source.js';

const defaultOut = (): string => join(process.cwd(), 'out');

export function registerRenderTools(server: McpServer): void {
  registerValidateTool(server);

  server.registerTool(
    'render_diagram',
    {
      title: 'Draw diagram',
      description: `Draws a diagram (${DIAGRAM_TYPES.join(' | ')}) in the report style and saves it to disk. Accepts JSON, .oak text, Mermaid, D2, Structurizr or Excalidraw. Returns {type, width, height, files: {svg, png…}, warnings?, lost?} and, with preview, the PNG image to review it. The still image shows everything, with no packets on the move; to see what happens and when, use explain_element with id "animate".`,
      inputSchema: {
        ...SpecSource,
        outDir: z.string().optional().describe('Output folder (default ./out of the process).'),
        name: z.string().optional().describe('Base name of the files.'),
        formats: z
          .array(z.enum(RENDER_FORMATS))
          .optional()
          .describe(`Default ["svg","png"]. The ones that move: ${MOTION_FORMATS.join(', ')} (mp4 needs ffmpeg) and html.`),
        motion: z
          .enum(MOTION_PRESETS)
          .optional()
          .describe('Preset of the formats that move: scene (only the actions), build (it assembles), walkthrough (camera tour) or pulse. Default: the one of the diagram, or scene if it has actions.'),
        scenario: z.string().optional().describe('Id of the scenario shown in the animated formats, instead of the animation of the diagram.'),
        theme: z.enum(EXPORT_THEMES).optional().describe('Default light.'),
        background: z.enum(EXPORT_BACKGROUNDS).optional().describe('Background (default solid; for the light svg, transparent).'),
        scale: z.number().int().min(1).max(3).optional().describe('Pixels per point (default 2 for images, 1 for those that move).'),
        preview: z.boolean().optional().describe('Attaches the PNG to the answer (default true).'),
      },
    },
    (args) =>
      attempt(async () => {
        const src = source(args);
        const preview = args.preview ?? true;
        const formats = [...new Set([...(args.formats ?? ['svg', 'png']), ...(preview ? (['png'] as const) : [])])];
        const { spec: titled, notices } = src.check(readDiagram);
        const name = args.name ?? src.name ?? slug(titled.title ?? titled.type);
        const { motion, scenario, theme, background, scale } = args;
        const res = await exportDiagram(src.data, args.outDir ?? defaultOut(), name, formats, { motion, scenario, theme, background, scale });
        const data = { type: res.spec.type, width: res.width, height: res.height, files: res.files, ...warningsOf(notices, res.warnings), ...lostIn(src.losses) };
        return ok(data, preview ? res.png : undefined);
      }),
  );

  server.registerTool(
    'convert',
    {
      title: 'Convert diagram',
      description:
        'Converts a diagram between formats: imports Mermaid, D2, Structurizr or Excalidraw (or reads JSON/.oak) and returns it as JSON, .oak text, Mermaid, or SQL CREATE TABLE for ER diagrams in the postgres, mysql, mariadb, sqlite and sqlserver dialects. Returns {format, file?, text, lost?}. With outPath it saves it to disk. lost says what could not be carried over.',
      inputSchema: {
        ...SpecSource,
        to: z.enum(CONVERT_TARGETS).describe('Output format.'),
        dialect: SqlDialectSchema.optional().describe('SQL dialect for to "sql" (default postgres).'),
        outPath: z.string().optional().describe('Absolute path where the result is saved (optional).'),
      },
    },
    (args) =>
      attempt(() => {
        const src = source(args);
        const out = convertTo(src.data, args.to, src.check, args.dialect === undefined ? undefined : { dialect: args.dialect });
        const losses = [...src.losses, ...out.losses];
        if (args.outPath) writeFileSync(args.outPath, out.text, 'utf8');
        return ok({ format: args.to, file: args.outPath || undefined, text: out.text, ...lostIn(losses) });
      }),
  );
}
