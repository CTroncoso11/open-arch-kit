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
import { attempt, ok } from './result.js';
import { asObject } from './room-edit.js';
import { DocId } from './tools-cloud.js';

const sync = jsonSync(Y);

const LINK_LETS: Record<LinkRole, string> = {
  view: 'verlo, sin cambiarlo',
  comment: 'verlo y comentarlo',
  edit: 'verlo y CAMBIARLO',
};

interface Consent extends PersonQuestion {
  /** What did not happen when the person does not say yes. */
  undone: string;
  /** How the person does it without the agent. */
  byHand: string;
}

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

  /** Runs `work` only with the yes of the person; the model reads what happened, and that it is not its decision. */
  const withConsent = async (consent: Consent, signal: AbortSignal, work: () => Promise<string>): Promise<CallToolResult> => {
    const answer = await askPerson(server, consent, signal);
    if (answer === 'yes') return ok(await work());
    if (answer === 'no') return ok(`La persona no lo aceptó: ${consent.undone}. No insistas ni lo hagas de otra forma.`);
    const reason = answer === 'cannot-ask' ? 'Esto lo decide la persona, y este cliente no sabe hacerle preguntas' : 'La persona no contestó';
    throw new Error(`${reason}: ${consent.undone}. Dile que lo haga ella en el editor: ${consent.byHand}`);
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
      title: 'Ver documento del servidor',
      description:
        `La imagen PNG de un documento del servidor como está ahora en la sala, con su tamaño y sus avisos. Úsala al terminar los cambios, para ver si se entiende: lo que se ve mal y se puede medir (cruces, solapes) ya lo dicen cloud_create_doc y cloud_edit_doc. No guarda ningún archivo. La imagen quieta muestra todo a la vez, también lo que en la animación aparece después o se esconde, y ningún paquete en viaje${hasCases ? '; con scenario muestra cómo queda el dibujo cuando ese caso termina' : ''}. Para saber qué pasa y cuándo, cloud_read_doc con explain "animate".`,
      inputSchema: {
        id: DocId,
        page: z.string().min(1).optional().describe('Página del documento de páginas (default: la primera).'),
        ...(hasCases && { scenario: z.string().min(1).optional().describe('Id del caso (scenario) cuyo final se ve.') }),
        part: z.array(z.string().min(1)).min(1).max(50).optional().describe('Ids de unas pocas cajas o grupos vecinos: muestra solo esa parte, de cerca. Úsalo cuando el dibujo es grande y no se leen los textos.'),
        theme: z.enum(EXPORT_THEMES).optional().describe('Default light.'),
      },
      annotations: READS,
    },
    ({ id, ...options }) =>
      attempt(async () => {
        const doc = asObject(await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc)));
        const { png, text } = await look(doc, `nube:${id}`, options);
        return ok(text, png);
      }),
  );

  server.registerTool(
    'cloud_rename_doc',
    {
      title: 'Renombrar documento del servidor',
      description: 'Cambia el nombre con el que un documento sale en la lista de la persona. El título que se ve en el dibujo es otro: ese se cambia con el comando diagram_settings en cloud_edit_doc.',
      inputSchema: { id: DocId, title: z.string().trim().min(1).max(200).describe('Nombre nuevo.') },
      annotations: ADDS,
    },
    ({ id, title }) =>
      attempt(async () => {
        const former = formerTitles.get(id) ?? (await client.getDoc(id)).title;
        await client.renameDoc(id, title);
        formerTitles.set(id, former);
        return ok(`El documento ${id} ahora se llama "${title}".`);
      }),
  );

  server.registerTool(
    'cloud_delete_doc',
    {
      title: 'Borrar documento del servidor',
      description:
        'Borra un documento del servidor, para todos y para siempre, con sus versiones y sus enlaces. Antes le pregunta a la persona en su cliente, y solo lo borra si ella dice que sí. Úsalo solo cuando la persona pidió borrar ese documento.',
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
            undone: 'no se borró nada',
            byHand: `en la lista de sus diagramas, con el botón de borrar de ese: ${homeUrl(config.url)}`,
          },
          signal,
          async () => {
            await client.deleteDoc(row.id);
            return `Borrado el documento ${row.id} (${quotedTitle(row.title)}).`;
          },
        );
      }),
  );

  server.registerTool(
    'cloud_share_doc',
    {
      title: 'Compartir documento del servidor',
      description:
        'Crea un enlace que abre un documento a cualquiera que lo tenga, y lo devuelve. Antes le pregunta a la persona en su cliente, y solo lo crea si ella dice que sí. Úsalo solo cuando la persona pidió compartirlo. Para dárselo a la misma persona no hace falta: usa la url de cloud_list_docs.',
      inputSchema: {
        id: DocId,
        role: z.enum(LINK_ROLES).describe('Lo que puede hacer quien tenga el enlace: view (ver), comment (ver y comentar) o edit (ver y cambiar). Elige el menor que sirva.'),
        expiresInDays: z.number().int().min(1).max(365).optional().describe('Días hasta que el enlace deja de abrir (default: no vence).'),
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
            undone: 'no se creó ningún enlace',
            byHand: `"Compartir" en ese diagrama: ${linkOf(row.id)}`,
          },
          signal,
          async () => `Enlace para ${LINK_LETS[role]}: ${await client.shareDoc(row.id, role, expiresInDays)}\n${until}.`,
        );
      }),
  );

  return true;
}
