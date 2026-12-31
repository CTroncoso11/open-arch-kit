import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { RENDER_FORMATS, exportDiagram, exportPages, type RenderFormat } from '../api.js';
import { CanvasOpSchema, isJsonObject, toJson, type JsonValue } from '../canvas-ops.js';
import { loadDoc, serialize, type Doc } from '../doc-text.js';
import { openText } from './all-problems.js';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { STARTERS } from '../live-data.js';
import { nameFrom, slug } from 'oak-format/engine/names.js';
import { formatOf, sourceFormat } from '../source.js';
import { DIAGRAM_TYPES, type DiagramType } from 'oak-format/engine/types.js';
import { EDITABLE_FORMATS, runOps, checkDoc, describeChecked, docKind, ifMissing, lineCount, readDoc, writeAtomic } from './document.js';
import { attempt, lossNote, ok } from './result.js';
import { FEW_TOOLS, type ToolMode } from './tool-mode.js';
import { EditableFormatSchema, template, templateText, type EditableFormat } from './tools-catalog.js';

const AbsolutePath = (what: string) => z.string().min(1).refine(isAbsolute, { message: 'debe ser una ruta absoluta' }).describe(what);

function editableFormat(path: string): EditableFormat {
  const format = formatOf(path);
  if (format === 'json' || format === 'oak') return format;
  throw new Error(`${path}: diagram_save escribe .json o .oak (${format ?? 'extensión desconocida'}). Para importar otros formatos usa convert.`);
}

function createdText(args: { template?: string; type?: DiagramType; title?: string }, format: EditableFormat): string {
  if (args.template !== undefined) {
    const t = template(args.template);
    if (args.title === undefined) return templateText(t, format);
    const data = toJson(loadDoc(t.content, `${t.id}.${t.format}`, t.format).data);
    return serialize(isJsonObject(data) ? { ...data, title: args.title } : data, format);
  }
  if (args.type === undefined) throw new Error('diagram_create: pasa template (list_starter_templates) o type.');
  const starter = toJson(STARTERS[args.type]);
  return serialize(isJsonObject(starter) && args.title !== undefined ? { ...starter, title: args.title } : starter, format);
}

async function renderNext(data: unknown, kind: string, path: string, outDir: string, formats: readonly RenderFormat[]): Promise<{ files: string[]; png?: Buffer }> {
  const name = nameFrom(path);
  if (kind === 'pages') {
    const res = await exportPages(data, dirname(path), outDir, name, formats);
    return { files: [...res.pages.flatMap((p) => Object.values(p.files)), ...Object.values(res.files)] };
  }
  const res = await exportDiagram(data, outDir, name, formats);
  return { files: Object.values(res.files), ...(res.png ? { png: res.png } : {}) };
}

function openReport(doc: Doc): string[] {
  const data: JsonValue = toJson(doc.data);
  const json = doc.format === 'json' ? doc.text : `${JSON.stringify(data, null, 2)}\n`;
  const out = ['--- JSON ---', json.trimEnd()];
  const oak = doc.format === 'oak' ? doc.text : toOak(data);
  return [`--- .oak (${doc.format === 'oak' ? 'el archivo' : 'equivalente'}) ---`, oak.trimEnd(), '', ...out];
}

export function registerFileTools(server: McpServer, { isOnline, hasAll }: ToolMode = FEW_TOOLS): void {
  if (hasAll || !isOnline) registerFileMakers(server);
  registerFileSaver(server, isOnline);
}

/** What the tools of the account also do: with one, a file is written with diagram_save and read with convert. */
function registerFileMakers(server: McpServer): void {
  server.registerTool(
    'diagram_create',
    {
      title: 'Crear diagrama (modo archivo)',
      description:
        'Crea un archivo de diagrama nuevo (.oak o .json) en una carpeta, desde una plantilla (list_starter_templates) o un tipo en blanco, sin necesitar el panel. Lo valida y devuelve la ruta y el texto. Después edítalo con canvas_edit pasando path, o reescríbelo con diagram_save.',
      inputSchema: {
        dir: AbsolutePath('Carpeta absoluta donde crear el archivo (se crea si no existe).'),
        template: z.string().optional().describe('Id de la plantilla (list_starter_templates).'),
        type: z.enum(DIAGRAM_TYPES).optional().describe('Tipo de diagrama si no hay plantilla.'),
        name: z.string().optional().describe('Nombre del archivo sin extensión (default: la plantilla, el título o el tipo).'),
        title: z.string().optional().describe('Título del diagrama.'),
        format: EditableFormatSchema.optional().describe('oak (default) o json.'),
        overwrite: z.boolean().optional().describe('Reemplaza el archivo si ya existe (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const format = args.format ?? 'oak';
        const text = createdText(args, format);
        const path = join(args.dir, `${slug((args.name ?? args.template ?? args.title ?? args.type ?? 'diagrama').replace(/\.(oak|json)$/i, ''))}.${format}`);
        const checked = await checkDoc(openText(text, path, format), args.dir);
        await mkdir(args.dir, { recursive: true });
        if (args.overwrite) await writeAtomic(path, text);
        else {
          await writeFile(path, text, { encoding: 'utf8', flag: 'wx' }).catch((err: unknown) => {
            throw err instanceof Error && 'code' in err && err.code === 'EEXIST' ? new Error(`Ya existe ${path}: pasa overwrite: true u otro name.`) : err;
          });
        }
        return ok(`Creado ${path} · ${describeChecked(checked)} · ${lineCount(text)} líneas\n\n${text}`);
      }),
  );

  server.registerTool(
    'diagram_open',
    {
      title: 'Abrir diagrama (modo archivo)',
      description:
        'Lee un archivo de diagrama (.oak, .json, .mmd, .d2, .dsl, .excalidraw) sin panel: devuelve la validación, el texto .oak y el spec JSON. Útil antes de editarlo con path.',
      inputSchema: { path: AbsolutePath('Ruta absoluta del archivo.') },
    },
    ({ path }) =>
      attempt(async () => {
        let doc: Doc;
        try {
          doc = await readDoc(path);
        } catch (err) {
          const text = await readFile(path, 'utf8');
          return ok(`${path}\nValidación: con errores\n${err instanceof Error ? err.message : String(err)}\n\n--- texto ---\n${text}`);
        }
        const status = await checkDoc(doc, dirname(path)).then(
          (c) => `OK · ${describeChecked(c)}`,
          (err: unknown) => `con errores\n${err instanceof Error ? err.message : String(err)}`,
        );
        const editable = EDITABLE_FORMATS.has(doc.format) ? '' : ` · solo lectura: guarda una copia .oak/.json con diagram_save o convert`;
        return ok([`${path} · ${doc.format}${editable}`, `Validación: ${status}${lossNote(doc.losses)}`, '', ...openReport(doc)].join('\n'));
      }),
  );
}

function registerFileSaver(server: McpServer, isOnline: boolean): void {
  server.registerTool(
    'diagram_save',
    {
      title: 'Guardar diagrama (modo archivo)',
      description:
        `${isOnline ? 'Solo si la persona quiere un archivo en su equipo (si no, cloud_create_doc). ' : ''}Escribe un diagrama .oak o .json sin panel, nuevo o ya existente: con text (cualquier formato soportado; se convierte al del archivo), spec (JSON) u ops (las de canvas_edit, sobre el archivo actual). Valida antes de escribir (si falla no toca el archivo y dice todos los errores con su línea) y, con render, lo dibuja al lado (svg, png, pdf, html, gif…).`,
      inputSchema: {
        path: AbsolutePath('Ruta absoluta del .oak o .json a escribir.'),
        text: z.string().optional().describe('Contenido nuevo como texto (.oak, JSON, Mermaid, D2, Structurizr, Excalidraw).'),
        spec: z.record(z.string(), z.unknown()).optional().describe('Contenido nuevo como spec JSON.'),
        ops: z.array(CanvasOpSchema).optional().describe('Operaciones de canvas_edit a aplicar sobre el contenido (o sobre el archivo actual).'),
        render: z.array(z.enum(RENDER_FORMATS)).optional().describe('Formatos a dibujar junto al archivo, ej. ["svg","png"]; gif, mp4 o svg-animated salen con la animación del diagrama.'),
        outDir: z.string().optional().describe('Carpeta de las imágenes (default: la del archivo).'),
      },
    },
    (args) =>
      attempt(async () => {
        const format = editableFormat(args.path);
        let losses: string[] = [];
        let base: string;
        if (args.text !== undefined) {
          const from = sourceFormat(args.text);
          const doc = openText(args.text, 'texto', from);
          losses = doc.losses;
          base = from === format ? args.text : serialize(toJson(doc.data), format);
        } else if (args.spec !== undefined) base = serialize(toJson(args.spec), format, await readFile(args.path, 'utf8').catch(ifMissing(undefined)));
        else if (args.ops !== undefined) base = await readFile(args.path, 'utf8');
        else throw new Error('diagram_save: pasa text, spec u ops.');
        const written = openText(base, args.path, format);
        const doc = args.ops && args.ops.length > 0 ? (await runOps(written, args.ops)).doc : written;
        const checked = await checkDoc(doc, dirname(args.path));
        await mkdir(dirname(args.path), { recursive: true });
        await writeAtomic(args.path, doc.text);
        const lines = [`Guardado ${args.path} · ${describeChecked(checked)} · ${lineCount(doc.text)} líneas`];
        let png: Buffer | undefined;
        if (args.render && args.render.length > 0) {
          const out = await renderNext(doc.data, checked.kind, args.path, args.outDir ?? dirname(args.path), args.render);
          lines.push(...out.files);
          png = out.png;
        }
        return ok(`${lines.join('\n')}${lossNote(losses)}`, png);
      }),
  );
}
