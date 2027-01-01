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
import { EDITABLE_FORMATS, runOps, checkDoc, ifMissing, lineCount, readDoc, writeAtomic } from './document.js';
import { attempt, fail, lostIn, ok, type Data } from './result.js';
import { FEW_TOOLS, type ToolMode } from './tool-mode.js';
import { EditableFormatSchema, template, templateText, type EditableFormat } from './tools-catalog.js';
import { checkedFacts } from './tools-validate.js';
import { issuesIn } from './issues.js';

const AbsolutePath = (what: string) => z.string().min(1).refine(isAbsolute, { message: 'must be an absolute path' }).describe(what);

function editableFormat(path: string): EditableFormat {
  const format = formatOf(path);
  if (format === 'json' || format === 'oak') return format;
  throw new Error(`${path}: diagram_save writes .json or .oak (${format ?? 'unknown extension'}). To import other formats use convert.`);
}

function createdText(args: { template?: string; type?: DiagramType; title?: string }, format: EditableFormat): string {
  if (args.template !== undefined) {
    const t = template(args.template);
    if (args.title === undefined) return templateText(t, format);
    const data = toJson(loadDoc(t.content, `${t.id}.${t.format}`, t.format).data);
    return serialize(isJsonObject(data) ? { ...data, title: args.title } : data, format);
  }
  if (args.type === undefined) throw new Error('diagram_create: pass template (list_starter_templates) or type.');
  const starter = toJson(STARTERS[args.type]);
  return serialize(isJsonObject(starter) && args.title !== undefined ? { ...starter, title: args.title } : starter, format);
}

interface Drawn {
  /** The files of the diagram, or of all the pages together. */
  files: Partial<Record<RenderFormat, string>>;
  pages?: { id: string; files: Partial<Record<RenderFormat, string>> }[];
  png?: Buffer;
}

async function renderNext(data: unknown, kind: string, path: string, outDir: string, formats: readonly RenderFormat[]): Promise<Drawn> {
  const name = nameFrom(path);
  if (kind === 'pages') {
    const res = await exportPages(data, dirname(path), outDir, name, formats);
    return { files: res.files, pages: res.pages.map(({ id, files }) => ({ id, files })) };
  }
  const { files, png } = await exportDiagram(data, outDir, name, formats);
  return { files, png };
}

/** What is wrong in a file that opens all the same: the problems, or the message, of the error that a tool would give. */
function faultOf(err: unknown): Data {
  const error = fail(err).structuredContent?.error;
  if (!isJsonObject(error)) return {};
  const { code: _code, message, ...rest } = error;
  return { ...rest, ...(message === undefined ? {} : { error: message }) };
}

/** A file that cannot be read as a diagram is given as its text, with what is wrong. */
async function unreadable(path: string, err: unknown): Promise<Data> {
  const text = await readFile(path, 'utf8');
  const format = sourceFormat(text, path);
  return { file: path, format, editable: EDITABLE_FORMATS.has(format), valid: false, ...faultOf(err), text };
}

async function opened(path: string): Promise<Data> {
  let doc: Doc;
  try {
    doc = await readDoc(path);
  } catch (err) {
    return unreadable(path, err);
  }
  const status = await checkDoc(doc, dirname(path)).then(
    (checked) => ({ valid: true, ...checkedFacts(checked) }),
    (err: unknown) => ({ valid: false, ...faultOf(err) }),
  );
  const json: JsonValue = toJson(doc.data);
  const oak = doc.format === 'oak' ? doc.text : toOak(json);
  return { file: path, format: doc.format, editable: EDITABLE_FORMATS.has(doc.format), ...status, ...lostIn(doc.losses), text: oak, json };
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
      title: 'Create diagram (file mode)',
      description:
        'Creates a new diagram file (.oak or .json) in a folder, from a template (list_starter_templates) or a blank type, without needing the panel. Validates it and returns {file, type, title?, plays?, lines, text}. Then edit it with canvas_edit passing path, or rewrite it with diagram_save.',
      inputSchema: {
        dir: AbsolutePath('Absolute folder where the file is created (it is made if it does not exist).'),
        template: z.string().optional().describe('Id of the template (list_starter_templates).'),
        type: z.enum(DIAGRAM_TYPES).optional().describe('Diagram type when there is no template.'),
        name: z.string().optional().describe('File name without extension (default: the template, the title or the type).'),
        title: z.string().optional().describe('Title of the diagram.'),
        format: EditableFormatSchema.optional().describe('oak (default) or json.'),
        overwrite: z.boolean().optional().describe('Replaces the file if it already exists (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const format = args.format ?? 'oak';
        const text = createdText(args, format);
        const path = join(args.dir, `${slug((args.name ?? args.template ?? args.title ?? args.type ?? 'diagram').replace(/\.(oak|json)$/i, ''))}.${format}`);
        const checked = await checkDoc(openText(text, path, format), args.dir);
        await mkdir(args.dir, { recursive: true });
        if (args.overwrite) await writeAtomic(path, text);
        else {
          await writeFile(path, text, { encoding: 'utf8', flag: 'wx' }).catch((err: unknown) => {
            throw err instanceof Error && 'code' in err && err.code === 'EEXIST' ? new Error(`${path} already exists: pass overwrite: true or another name.`) : err;
          });
        }
        return ok({ file: path, ...checkedFacts(checked), lines: lineCount(text), text });
      }),
  );

  server.registerTool(
    'diagram_open',
    {
      title: 'Open diagram (file mode)',
      description:
        'Reads a diagram file (.oak, .json, .mmd, .d2, .dsl, .excalidraw) without the panel. Returns {file, format, editable, valid, type?, title?, plays?, problems? or error?, lost?, text, json}: the validation, the .oak text (the file, or its equivalent) and the JSON spec. A file that cannot be read gives its raw content in text and no json. editable false means read only: save a .oak/.json copy with diagram_save or convert. Useful before editing it with path.',
      inputSchema: { path: AbsolutePath('Absolute path of the file.') },
    },
    ({ path }) => attempt(async () => ok(await opened(path))),
  );
}

function registerFileSaver(server: McpServer, isOnline: boolean): void {
  server.registerTool(
    'diagram_save',
    {
      title: 'Save diagram (file mode)',
      description:
        `${isOnline ? 'Only if the person wants a file on their computer (otherwise cloud_create_doc). ' : ''}Writes a .oak or .json diagram without the panel, new or existing: with text (any supported format; it is converted to that of the file), spec (JSON) or ops (those of canvas_edit, on the current file). Validates before writing (if it fails it does not touch the file and reports every error with its line) and, with render, draws it alongside (svg, png, pdf, html, gif…). Returns {file, type, title?, plays?, lines, files?, pages?, lost?, issues?}. issues is what looks wrong in the drawing, measured: correct it before you say that it is good.`,
      inputSchema: {
        path: AbsolutePath('Absolute path of the .oak or .json to write.'),
        text: z.string().optional().describe('New content as text (.oak, JSON, Mermaid, D2, Structurizr, Excalidraw).'),
        spec: z.record(z.string(), z.unknown()).optional().describe('New content as a JSON spec.'),
        ops: z.array(CanvasOpSchema).optional().describe('canvas_edit operations to apply to the content (or to the current file).'),
        render: z.array(z.enum(RENDER_FORMATS)).optional().describe('Formats to draw next to the file, e.g. ["svg","png"]; gif, mp4 or svg-animated come out with the animation of the diagram.'),
        outDir: z.string().optional().describe('Folder for the images (default: that of the file).'),
      },
    },
    (args) =>
      attempt(async () => {
        const format = editableFormat(args.path);
        let losses: string[] = [];
        let base: string;
        if (args.text !== undefined) {
          const from = sourceFormat(args.text);
          const doc = openText(args.text, 'text', from);
          losses = doc.losses;
          base = from === format ? args.text : serialize(toJson(doc.data), format);
        } else if (args.spec !== undefined) base = serialize(toJson(args.spec), format, await readFile(args.path, 'utf8').catch(ifMissing(undefined)));
        else if (args.ops !== undefined) base = await readFile(args.path, 'utf8');
        else throw new Error('diagram_save: pass text, spec or ops.');
        const written = openText(base, args.path, format);
        const doc = args.ops && args.ops.length > 0 ? (await runOps(written, args.ops)).doc : written;
        const checked = await checkDoc(doc, dirname(args.path));
        await mkdir(dirname(args.path), { recursive: true });
        await writeAtomic(args.path, doc.text);
        const drawn = args.render && args.render.length > 0 ? await renderNext(doc.data, checked.kind, args.path, args.outDir ?? dirname(args.path), args.render) : undefined;
        const data = { file: args.path, ...checkedFacts(checked), lines: lineCount(doc.text), files: drawn?.files, pages: drawn?.pages, ...lostIn(losses), ...(await issuesIn(doc.data)) };
        return ok(data, drawn?.png);
      }),
  );
}
