import { readdir, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { z } from 'zod';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { templatesTexts } from './i18n/templates.js';
import { STARTER_TYPES, localStarters } from './live-data.js';
import { HttpError } from 'oak-format/engine/failure.js';
import { inside, isErrno, isRecord, json, readBody, type Routes } from './live-http.js';
import { fileNameOf, numbered, withTitle } from './new-names.js';
import { formatOf } from './source.js';
import { findTemplate } from './templates.js';
import { DOC_FORMATS, type DocFormat } from './sync/json-yjs.js';

const Name = z.string().trim().min(1);
const StarterNew = z.object({ name: Name, type: z.enum(STARTER_TYPES), format: z.enum(DOC_FORMATS).default('json') });
const TemplateNew = z.object({ name: Name, template: z.string().min(1) });

interface NewFile {
  name: string;
  ext: DocFormat;
  /** The text of the file once its final name is known: a title it shows is that name. */
  content: (name: string) => string;
}

const jsonText = (data: object): string => JSON.stringify(data, null, 2) + '\n';

function fromStarter(body: z.infer<typeof StarterNew>): NewFile {
  const oak = body.format === 'oak';
  const starter = (name: string) => withTitle(localStarters()[body.type], name);
  return { name: body.name, ext: oak ? 'oak' : 'json', content: (name) => (oak ? toOak(starter(name)) : jsonText(starter(name))) };
}

/** The line of the title, or the first line of the types that have it there. */
const OAK_TITLE = /^(title|topic \S+) "(?:[^"\\]|\\.)*"/m;

function fromTemplate(body: z.infer<typeof TemplateNew>): NewFile {
  const template = findTemplate(body.template);
  if (!template) throw new HttpError(404, templatesTexts().api.noTemplate(body.template));
  const { format, content } = template;
  return {
    name: body.name,
    ext: format,
    content: (name) => {
      if (format === 'oak') return content.replace(OAK_TITLE, (_whole, head: string) => `${head} ${JSON.stringify(name)}`);
      const data: unknown = JSON.parse(content);
      return isRecord(data) ? jsonText(withTitle(data, name)) : content;
    },
  };
}

/** The names a new diagram may not repeat, whatever their format: the panel shows them without the extension. */
async function diagramNames(root: string): Promise<string[]> {
  return (await readdir(root)).filter((file) => formatOf(file)).map((file) => file.slice(0, -extname(file).length));
}

/** Writes the file under the first free name (`name`, `name (2)`…), never over another one, and returns its path. */
async function writeNew(root: string, next: NewFile): Promise<string> {
  const wanted = fileNameOf(next.name.replace(/\.(json|oak)$/i, ''), templatesTexts().starters.newDiagram);
  const taken = await diagramNames(root);
  for (;;) {
    const name = numbered(wanted, taken);
    const rel = `${name}.${next.ext}`;
    try {
      await writeFile(inside(root, rel), next.content(name), { encoding: 'utf8', flag: 'wx' });
      return rel;
    } catch (err) {
      if (!isErrno(err, 'EEXIST')) throw err;
      taken.push(name);
    }
  }
}

/** POST /api/new (from a starter type or a template id). */
export function templateRoutes(root: string): Routes {
  return {
    'POST /api/new': async (req, res) => {
      const raw = await readBody(req);
      const next = isRecord(raw) && 'template' in raw ? fromTemplate(TemplateNew.parse(raw)) : fromStarter(StarterNew.parse(raw));
      json(res, 201, { path: await writeNew(root, next) });
    },
  };
}
