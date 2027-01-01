import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { EXPORT_THEMES } from 'oak-format/engine/theme.js';
import * as Y from 'yjs';
import { z } from 'zod';
import type { CloudDocRow } from '../cloud-api.js';
import { CloudClient, LINK_ROLES, cloudConfigFromEnv, docUrl, homeUrl, type CloudClientDeps, type LinkRole } from '../cloud-client.js';
import { jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { askPerson, quotedTitle, type PersonQuestion } from './ask-person.js';
import { ADDS, CHANGES, READS } from './annotations.js';
import type { Look, LookOptions } from './look-drawing.js';
import { attempt, ok, type Data } from './result.js';
import { asObject } from './room-edit.js';
import { DocId } from './tools-cloud.js';

const sync = jsonSync(Y);

/* What the person reads is in Spanish, whatever language the agent works in. */
const LINK_LETS: Record<LinkRole, string> = {
  view: 'verlo, sin cambiarlo',
  comment: 'verlo y comentarlo',
  edit: 'verlo y CAMBIARLO',
};

interface Consent extends PersonQuestion {
  /** The field of the answer that says if it was done. */
  outcome: 'deleted' | 'shared';
  /** Where the person does it without the agent. */
  url: string;
}

/** What the description of a tool that asks says of the answers that are not a yes. */
const notDone = (outcome: Consent['outcome'], how: string): string =>
  `With ${outcome}: false nothing was done. reason "declined": the person did not accept, do not insist or do it another way. reason "cannot_ask" (this is for the person to decide, and this client cannot ask them) or "unanswered": tell the person to do it in the editor, at url (${how}).`;

export interface CloudDocDeps extends CloudClientDeps {
  /** Draws a document where there is no browser: only still images, without the end of a case. */
  look?: (doc: JsonObject, name: string, options: LookOptions) => Promise<Look>;
}

/** Registers the tools for one document of the account: look at it, rename it, and what only the person decides. Returns whether it did. */
export function registerCloudDocTools(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: CloudDocDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;
  const client = new CloudClient(config, deps);
  const linkOf = (id: string): string => docUrl(config.url, id);
  const hasCases = deps.look === undefined;
  const look: CloudDocDeps['look'] = deps.look ?? (async (...args) => (await import('./look.js')).lookAt(...args));
  /** The titles that documents had before an agent changed them here: the person knows them by those. */
  const formerTitles = new Map<string, string>();

  /** Runs `work` only with the yes of the person; the model reads if it was done, or why not. */
  const withConsent = async (consent: Consent, signal: AbortSignal, work: () => Promise<Data>): Promise<CallToolResult> => {
    const answer = await askPerson(server, consent, signal);
    if (answer === 'yes') return ok({ [consent.outcome]: true, ...(await work()) });
    if (answer === 'no') return ok({ [consent.outcome]: false, reason: 'declined' });
    return { ...ok({ [consent.outcome]: false, reason: answer === 'cannot-ask' ? 'cannot_ask' : 'unanswered', url: consent.url }), isError: true };
  };

  /** The document as a person recognizes it. */
  const shown = ({ id, title }: CloudDocRow): string => {
    const former = formerTitles.get(id);
    const renamed = former === undefined || former === title ? '' : `\nOJO: hasta hace poco se llamaba ${quotedTitle(former)}; un agente le cambió el nombre.`;
    return `Título: ${quotedTitle(title)}${renamed}\nPara verlo antes de decidir: ${linkOf(id)}`;
  };

  server.registerTool(
    'cloud_look',
    {
      title: 'See a document of the server',
      description:
        `The PNG image of a document of the server as it is now in the room, with the size of the drawing (width, height) and its warnings. Use it when the changes are done, to see if it is understood: what looks wrong and can be measured (crossings, overlaps) is already in the issues of cloud_create_doc and cloud_edit_doc. It saves no file. The still image shows everything at the same time, also what appears later or is hidden in the animation, and no packet on its way${hasCases ? '; with scenario it shows how the drawing is left when that scenario ends' : ''}. To know what happens and when, cloud_read_doc with explain "animate". With textReadable: false the image is reduced to scale (1 is the full size) and its texts cannot be read: it serves to see the shape, not to check the texts. To read them, ask for a part, with the ids of a few neighbouring boxes, or read the document with cloud_read_doc.`,
      inputSchema: {
        id: DocId,
        page: z.string().min(1).optional().describe('Page of a document with pages (default: the first one).'),
        ...(hasCases && { scenario: z.string().min(1).optional().describe('Id of the scenario whose end is shown.') }),
        part: z.array(z.string().min(1)).min(1).max(50).optional().describe('Ids of a few neighbouring boxes or groups: shows only that part, from near; whole is then the size of all the drawing. Use it when the drawing is large and the texts cannot be read.'),
        theme: z.enum(EXPORT_THEMES).optional().describe('Default light.'),
      },
      annotations: READS,
    },
    ({ id, ...options }) =>
      attempt(async () => {
        const doc = asObject(await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc)));
        const { png, data } = await look(doc, `cloud:${id}`, options);
        return ok({ id, ...data }, png);
      }),
  );

  server.registerTool(
    'cloud_rename_doc',
    {
      title: 'Rename a document of the server',
      description: 'Changes the name that a document has in the list of the person. The title that is seen in the drawing is another one: that one is changed with the command diagram_settings in cloud_edit_doc.',
      inputSchema: { id: DocId, title: z.string().trim().min(1).max(200).describe('New name.') },
      annotations: ADDS,
    },
    ({ id, title }) =>
      attempt(async () => {
        const former = formerTitles.get(id) ?? (await client.getDoc(id)).title;
        await client.renameDoc(id, title);
        formerTitles.set(id, former);
        return ok({ id, title });
      }),
  );

  server.registerTool(
    'cloud_delete_doc',
    {
      title: 'Delete a document of the server',
      description:
        `Deletes a document of the server, for everyone and for good, with its versions and its links. Before that it asks the person in their client, in the language of the person, and only deletes it if they say yes. Use it only when the person asked to delete that document. ${notDone('deleted', 'there, in the list of their diagrams, with the delete button of that one')}`,
      inputSchema: { id: DocId },
      annotations: CHANGES,
    },
    ({ id }, { signal }) =>
      attempt(async () => {
        const row = await client.getDoc(id);
        return withConsent(
          {
            text: `Un agente quiere BORRAR un diagrama tuyo. Se borra para todos, con sus versiones y sus enlaces, y no se puede deshacer.\n${shown(row)}`,
            yes: 'Sí, borrar este diagrama para siempre',
            outcome: 'deleted',
            url: homeUrl(config.url),
          },
          signal,
          async () => {
            await client.deleteDoc(row.id);
            return { id: row.id, title: row.title };
          },
        );
      }),
  );

  server.registerTool(
    'cloud_share_doc',
    {
      title: 'Share a document of the server',
      description:
        `Creates a link that opens a document to anyone who has it, and returns it in url. Before that it asks the person in their client, in the language of the person, and only creates it if they say yes. Use it only when the person asked to share it. To give it to the same person it is not needed: use the url of cloud_list_docs. ${notDone('shared', 'there, which is that diagram and not a link to share, with its share button')}`,
      inputSchema: {
        id: DocId,
        role: z.enum(LINK_ROLES).describe('What someone who has the link can do: view (see), comment (see and comment) or edit (see and change). Choose the least one that serves.'),
        expiresInDays: z.number().int().min(1).max(365).optional().describe('Days until the link stops opening (default: it does not expire).'),
      },
      annotations: { ...ADDS, openWorldHint: true },
    },
    ({ id, role, expiresInDays }, { signal }) =>
      attempt(async () => {
        const row = await client.getDoc(id);
        const until = expiresInDays === undefined ? 'El enlace no vence' : `El enlace vence en ${expiresInDays} ${expiresInDays === 1 ? 'día' : 'días'}`;
        return withConsent(
          {
            text: `Un agente quiere COMPARTIR un diagrama tuyo con un enlace. Cualquiera que tenga el enlace podrá ${LINK_LETS[role]}. ${until}.\n${shown(row)}`,
            yes: `Sí, crear un enlace para ${LINK_LETS[role]}`,
            outcome: 'shared',
            url: linkOf(row.id),
          },
          signal,
          async () => ({ url: await client.shareDoc(row.id, role, expiresInDays), role, ...(expiresInDays === undefined ? {} : { expiresInDays }) }),
        );
      }),
  );

  return true;
}
