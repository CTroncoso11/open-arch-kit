import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as Y from 'yjs';
import { z } from 'zod';
import { CanvasOpSchema } from '../canvas-ops.js';
import { REF_HELP } from '../commands/index.js';
import { loadDoc } from '../doc-text.js';
import { jsonSync } from '../sync/json-yjs.js';
import { AGENT_USER, CloudClient, cloudConfigFromEnv, docUrl, type CloudClientDeps } from '../cloud-client.js';
import { messageOf } from '../effects.js';
import { noFileRefs } from '../diagram-ref.js';
import { checkDoc, describeChecked } from './document.js';
import { EXPLAIN_REF_HELP, explainRef } from './explain-ref.js';
import { ADDS, CHANGES, READS } from './annotations.js';
import { attempt, lossNote, ok } from './result.js';
import { asObject, editRoom } from './room-edit.js';
import { seenNote } from './seen-note.js';
import { InlineSource, source, SpecSource } from './source.js';

const sync = jsonSync(Y);
const DEFAULT_TITLE = 'Diagrama';
export const DocId = z.string().min(1).describe('Id del documento (cloud_list_docs).');
/** How long Claude stays in the room after an edit: the panel waits up to 1.5 s for the new render and highlights for 2.6 s. */
const AGENT_STAY_MS = 4500;

export interface CloudToolDeps extends CloudClientDeps {
  /** How long Claude stays in the room after an edit. Default AGENT_STAY_MS. */
  agentStayMs?: number;
  /** Whether a diagram can come from a file of this computer (default); on a server that file would be one of the server. */
  hasFiles?: boolean;
}

/**
 * Tells the server that this agent started, so the editor shows it connected before it uses any tool. Only with a token:
 * without one there is nobody to show it to. It never fails: the MCP also works without the server.
 */
export async function greetServer(env: NodeJS.ProcessEnv = process.env, deps: CloudClientDeps = {}, log: (line: string) => void = console.error): Promise<void> {
  const config = cloudConfigFromEnv(env);
  if (!config?.token) return;
  try {
    await new CloudClient(config, deps).hello();
  } catch (err) {
    log(`open-arch-kit: ${messageOf(err)}`);
  }
}

/** Registers the cloud_* tools when OAK_SERVER_URL is set; returns whether it did. */
export function registerCloudTools(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: CloudToolDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;
  const client = new CloudClient(config, deps);
  const linkOf = (id: string): string => docUrl(config.url, id);
  const { hasFiles = true } = deps;

  server.registerTool(
    'cloud_list_docs',
    {
      title: 'Documentos del servidor',
      description: `Lista los documentos del servidor colaborativo (${config.url}) que puedes abrir: id, title, kind, updatedAt, role (owner, edit, comment, view) y url para la persona.`,
      inputSchema: {},
      annotations: READS,
    },
    () =>
      attempt(async () => {
        const rows = (await client.listDocs()).map(({ id, title, kind, updatedAt, role }) => ({ id, title, kind: kind ?? null, updatedAt, role, url: linkOf(id) }));
        return ok(rows.length > 0 ? JSON.stringify(rows, null, 2) : 'No hay documentos.');
      }),
  );

  server.registerTool(
    'cloud_create_doc',
    {
      title: 'Crear diagrama en el editor',
      description: `Crea un diagrama nuevo en la cuenta de la persona (${config.url}) y devuelve su enlace. Es la forma de dibujar cuando la persona pide un diagrama: pasa text (.oak, Mermaid, D2, Structurizr…)${hasFiles ? ', spec (JSON) o path (un archivo de este equipo)' : ' o spec (JSON)'}. Se valida antes de crearse: si no sirve, dice todos los errores con su línea. Después míralo con cloud_look y cámbialo con cloud_edit_doc, no crees otro.`,
      inputSchema: { title: z.string().trim().min(1).max(200).optional().describe('Nombre del diagrama (default: el title del diagrama).'), ...(hasFiles ? SpecSource : InlineSource) },
      annotations: ADDS,
    },
    (args) =>
      attempt(async () => {
        const src = source(args);
        const checked = await checkDoc(src, noFileRefs);
        const title = args.title ?? checked.title ?? src.name ?? DEFAULT_TITLE;
        const id = await client.createDoc(title, src.format === 'oak' && checked.kind === 'diagram' ? 'oak' : 'json', asObject(src.data));
        return ok(`Creado "${title}" · ${describeChecked(checked)} · id ${id}\nEnlace para la persona: ${linkOf(id)}${lossNote(src.losses)}${await seenNote(src.data)}`);
      }),
  );

  server.registerTool(
    'cloud_read_doc',
    {
      title: 'Leer documento del servidor',
      description: 'Devuelve el JSON actual de un documento del servidor colaborativo, con los cambios que la gente está haciendo en vivo. Con explain devuelve en su lugar la explicación de una parte.',
      inputSchema: {
        id: DocId,
        explain: z.string().min(1).optional().describe(`Lo que se explica en vez de devolver el JSON: ${REF_HELP}, ${EXPLAIN_REF_HELP}.`),
        page: z.string().optional().describe('Página del documento de páginas, para explain (default: la única).'),
      },
      annotations: READS,
    },
    ({ id, explain, page }) =>
      attempt(async () => {
        const data = asObject(await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc)));
        const json = JSON.stringify(data, null, 2);
        return ok(explain === undefined ? json : await explainRef({ doc: loadDoc(json, `nube:${id}`, 'json'), data }, page, explain));
      }),
  );

  server.registerTool(
    'cloud_edit_doc',
    {
      title: 'Editar documento del servidor',
      description:
        'Edita un documento del servidor colaborativo. Usa comandos del editor, {op: "command", name, args, page?}: add_node, connect, set_text, style, move, delete, animation_edit… command_help los lista y da sus argumentos. Van varios en una llamada y entran todos o ninguno. set, add, delete, move y replace tocan el JSON y son el último recurso. Entra a la sala como "Claude", así la gente lo ve mientras edita; el cambio se mezcla con lo que otros hacen a la vez y se valida antes de enviarse: si queda mal no entra, y dice todos los errores. Después míralo con cloud_look.',
      inputSchema: { id: DocId, ops: z.array(CanvasOpSchema).min(1).describe('Operaciones, en orden.') },
      annotations: CHANGES,
    },
    ({ id, ops }) => attempt(async () => ok(await client.inRoom(id, AGENT_USER, (conn) => editRoom(conn, id, ops), deps.agentStayMs ?? AGENT_STAY_MS))),
  );

  return true;
}
