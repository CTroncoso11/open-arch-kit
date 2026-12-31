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
import { attempt, lossNote, noticeNote, ok } from './result.js';
import { SpecSource, source } from './source.js';

const defaultOut = (): string => join(process.cwd(), 'out');

export function registerRenderTools(server: McpServer): void {
  registerValidateTool(server);

  server.registerTool(
    'render_diagram',
    {
      title: 'Dibujar diagrama',
      description: `Dibuja un diagrama (${DIAGRAM_TYPES.join(' | ')}) con la estética del informe y lo guarda en disco. Acepta JSON, texto .oak, Mermaid, D2, Structurizr o Excalidraw. Devuelve las rutas y, con preview, la imagen PNG para revisarla. La imagen quieta muestra todo, sin paquetes en viaje; para ver qué pasa y cuándo usa explain_element con id "animate".`,
      inputSchema: {
        ...SpecSource,
        outDir: z.string().optional().describe('Carpeta de salida (default ./out del proceso).'),
        name: z.string().optional().describe('Nombre base de los archivos.'),
        formats: z
          .array(z.enum(RENDER_FORMATS))
          .optional()
          .describe(`Default ["svg","png"]. Se mueven ${MOTION_FORMATS.join(', ')} (mp4 necesita ffmpeg) y html.`),
        motion: z
          .enum(MOTION_PRESETS)
          .optional()
          .describe('Preset de los formatos que se mueven: scene (solo las acciones), build (se arma), walkthrough (recorrido con cámara) o pulse. Default: el del diagrama, o scene si tiene acciones.'),
        scenario: z.string().optional().describe('Id del caso (scenario) que se ve en los formatos animados, en lugar de la animación del diagrama.'),
        theme: z.enum(EXPORT_THEMES).optional().describe('Default light.'),
        background: z.enum(EXPORT_BACKGROUNDS).optional().describe('Fondo (default solid; el svg claro, transparent).'),
        scale: z.number().int().min(1).max(3).optional().describe('Píxeles por punto (default 2 en imágenes, 1 en las que se mueven).'),
        preview: z.boolean().optional().describe('Adjunta el PNG en la respuesta (default true).'),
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
        const files = Object.entries(res.files).map(([k, v]) => `${k}: ${v}`).join('\n');
        return ok(`${res.spec.type} · ${res.width}×${res.height} px\n${files}${noticeNote(notices, res.warnings)}${lossNote(src.losses)}`, preview ? res.png : undefined);
      }),
  );

  server.registerTool(
    'convert',
    {
      title: 'Convertir diagrama',
      description:
        'Convierte un diagrama entre formatos: importa Mermaid, D2, Structurizr o Excalidraw (o lee JSON/.oak) y lo devuelve como JSON, texto .oak, Mermaid o SQL CREATE TABLE para diagramas ER en los dialectos postgres, mysql, mariadb, sqlite y sqlserver. Con outPath lo guarda en disco. Indica lo que no se pudo llevar.',
      inputSchema: {
        ...SpecSource,
        to: z.enum(CONVERT_TARGETS).describe('Formato de salida.'),
        dialect: SqlDialectSchema.optional().describe('Dialecto SQL para to "sql" (default postgres).'),
        outPath: z.string().optional().describe('Ruta absoluta donde guardar el resultado (opcional).'),
      },
    },
    (args) =>
      attempt(() => {
        const src = source(args);
        const out = convertTo(src.data, args.to, src.check, args.dialect === undefined ? undefined : { dialect: args.dialect });
        const losses = [...src.losses, ...out.losses];
        if (args.outPath) writeFileSync(args.outPath, out.text, 'utf8');
        return ok(`${args.outPath ? `Guardado en ${args.outPath}\n\n` : ''}${out.text}${lossNote(losses)}`);
      }),
  );
}
