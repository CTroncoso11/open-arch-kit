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
import { checkDoc } from './document.js';
import { EXPLAIN_REF_HELP, explainRef } from './explain-ref.js';
import { ADDS, CHANGES, READS } from './annotations.js';
import { attempt, lostIn, ok } from './result.js';
import { issuesIn } from './issues.js';
import { asObject, editRoom } from './room-edit.js';
import { InlineSource, source, SpecSource } from './source.js';

const sync = jsonSync(Y);
const DEFAULT_TITLE = 'Diagram';
export const DocId = z.string().min(1).describe('Id of the document (cloud_list_docs).');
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
      title: 'Documents of the server',
      description: `Lists the documents of the collaborative server (${config.url}) that you can open, as docs: id, title, kind, updatedAt, role (owner, edit, comment, view) and url for the person.`,
      inputSchema: {},
      annotations: READS,
    },
    () =>
      attempt(async () => {
        const docs = (await client.listDocs()).map(({ id, title, kind, updatedAt, role }) => ({ id, title, ...(kind ? { kind } : {}), updatedAt, role, url: linkOf(id) }));
        return ok({ docs });
      }),
  );

  server.registerTool(
    'cloud_create_doc',
    {
      title: 'Create a diagram in the editor',
      description: `Creates a new diagram in the account of the person (${config.url}) and returns its id and its link (url, for the person). It is the way to draw when the person asks for a diagram: pass text (.oak, Mermaid, D2, Structurizr…)${hasFiles ? ', spec (JSON) or path (a file of this computer)' : ' or spec (JSON)'}. It is validated before it is created: if it is not good, the error has all the problems with their line. issues is what looks wrong in the drawing; lost, what could not be taken from the other format. Then look at it with cloud_look and change it with cloud_edit_doc, do not create another one.`,
      inputSchema: { title: z.string().trim().min(1).max(200).optional().describe('Name of the diagram (default: the title of the diagram).'), ...(hasFiles ? SpecSource : InlineSource) },
      annotations: ADDS,
    },
    (args) =>
      attempt(async () => {
        const src = source(args);
        const checked = await checkDoc(src, noFileRefs);
        const title = args.title ?? checked.title ?? src.name ?? DEFAULT_TITLE;
        const id = await client.createDoc(title, src.format === 'oak' && checked.kind === 'diagram' ? 'oak' : 'json', asObject(src.data));
        return ok({ id, title, type: checked.type, url: linkOf(id), ...(checked.plays ? { plays: checked.plays } : {}), ...lostIn(src.losses), ...(await issuesIn(src.data)) });
      }),
  );

  server.registerTool(
    'cloud_read_doc',
    {
      title: 'Read a document of the server',
      description: 'Returns the current JSON of a document of the collaborative server in text, with the changes that people are making live. With explain it returns in its place the explanation of one part. When the answer is too long, cut names the field that was shortened and the length that it had (letters of a text, items of a list), and a text that was cut is not whole JSON: ask for a part with explain, and with page.',
      inputSchema: {
        id: DocId,
        explain: z.string().min(1).optional().describe(`What is explained instead of returning the JSON: ${REF_HELP}, ${EXPLAIN_REF_HELP}.`),
        page: z.string().optional().describe('Page of a document with pages, for explain (default: the only one).'),
      },
      annotations: READS,
    },
    ({ id, explain, page }) =>
      attempt(async () => {
        const data = asObject(await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc)));
        // The lines that an explanation gives are the ones of this text.
        const text = JSON.stringify(data, null, 2);
        if (explain !== undefined) return ok({ id, explain: await explainRef({ doc: loadDoc(text, `cloud:${id}`, 'json'), data }, page, explain) });
        return ok({ id, title: data.title, type: data.type, format: 'json', text });
      }),
  );

  server.registerTool(
    'cloud_edit_doc',
    {
      title: 'Edit a document of the server',
      description:
        'Edits a document of the collaborative server. Use commands of the editor, {op: "command", name, args, page?}: add_node, connect, set_text, style, move, delete, animation_edit… command_help lists them and gives their arguments. For example {op: "command", name: "style", args: {ids: ["api"], fill: "#ffeeaa"}}; a connection is "a->b" and takes line: "dashed" and color. Several go in one call, and all of them go in or none. set, add, delete, move and replace touch the JSON and are the last resort. It enters the room as "Claude", so people see it while it edits; the change is merged with what others do at the same time and is validated before it is sent: if the result is wrong it does not go in, and the error has all the problems. It returns changed, done (what each command changed or made) and issues (what looks wrong in the drawing). Then look at it with cloud_look.',
      inputSchema: { id: DocId, ops: z.array(CanvasOpSchema).min(1).describe('Operations, in order.') },
      annotations: CHANGES,
    },
    ({ id, ops }) => attempt(async () => ok({ ...(await client.inRoom(id, AGENT_USER, (conn) => editRoom(conn, id, ops), deps.agentStayMs ?? AGENT_STAY_MS)) })),
  );

  return true;
}
