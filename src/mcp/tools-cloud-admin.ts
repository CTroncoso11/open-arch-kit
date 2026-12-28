import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as Y from 'yjs';
import { z } from 'zod';
import { AGENT_USER, CloudClient, cloudConfigFromEnv, type CloudClientDeps, type DocConnection } from '../cloud-client.js';
import { diffDocs, diffSummary, isDiffable, withDefinitions, type DiffBoxes, type DocDiff } from '../model/diff.js';
import { fourChanges } from '../model/four-diff.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { viewOf } from 'oak-format/engine/model/pages.js';
import { DOC_META, docFormatOf, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { acceptProposal, discardProposal, readProposal, type ConnectorProposal } from '../sync/proposal.js';
import { viewBoxes } from './boxes.js';
import { serialize } from '../doc-text.js';
import { ADDS, CHANGES, READS } from './annotations.js';
import { attempt, ok } from './result.js';
import { DocId } from './tools-cloud.js';
import { editRoom } from './room-edit.js';

const sync = jsonSync(Y);
const AGENT_ORIGIN = 'agent';
const EDIT_ROLES: ReadonlySet<string> = new Set(['owner', 'edit']);
const VersionId = z.string().min(1).describe('Id de la versión (cloud_versions).');

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function viewDoc(doc: JsonObject, page: string | undefined): ResolvedDoc {
  const view = viewOf(doc, page);
  if (!view) throw new Error(`No existe la página "${page ?? ''}".`);
  if (view.kind === 'file') throw new Error(`La página "${view.page.id}" es un archivo aparte: no se compara desde la nube.`);
  return resolveLook(view.doc, definitionsFor(doc, page));
}

function describeDiff(diff: DocDiff): string {
  const lines = diff.items.map((i) => `${i.status} ${i.target} ${i.label}${i.aspects.length > 0 ? ` (${i.aspects.join(', ')})` : ''}`);
  return [diffSummary(diff), ...lines].join('\n');
}

/** Server render of the two sides, as the agent aligns with: elements the document does not pin count as moved by where they are drawn. */
async function diffBoxes(version: JsonObject, current: JsonObject, page: string | undefined): Promise<DiffBoxes> {
  try {
    return { before: await viewBoxes(version, page), after: await viewBoxes(current, page) };
  } catch {
    return {};
  }
}

export async function compareDocs(version: JsonObject, current: JsonObject, page?: string): Promise<string> {
  const before = viewDoc(version, page);
  const after = viewDoc(current, page);
  if (!isDiffable(after)) return ['Este documento no es un diagrama de grafo: no hay diferencias que listar.', ...fourChanges(version, current)].join('\n');
  return describeDiff(withDefinitions(diffDocs(before, after, await diffBoxes(version, current, page)), version, current));
}

function summaryOf(proposal: ConnectorProposal): { repo: string; commit: string | null; at: string; added: number; removed: number; changed: number; definitions?: string[]; applicable: boolean } {
  return {
    repo: proposal.source.repo,
    commit: proposal.source.commit ?? null,
    at: proposal.source.at,
    ...proposal.summary,
    applicable: proposal.base !== undefined && proposal.content !== undefined,
  };
}

const proposalOf = (conn: DocConnection): ConnectorProposal | undefined => readProposal(conn.doc);

/** Applies or discards the room's pending proposal as the agent and waits for the server to have it. */
async function settle(conn: DocConnection, id: string, accept: boolean): Promise<string> {
  const proposal = proposalOf(conn);
  if (!proposal) return `${id}: no hay una propuesta pendiente.`;
  if (accept) {
    if (!acceptProposal(conn.doc, AGENT_ORIGIN)) return `${id}: la propuesta era demasiado grande para llevar el contenido; aplícala desde el panel.`;
  } else {
    discardProposal(conn.doc, AGENT_ORIGIN);
  }
  await conn.flush();
  return `${id}: propuesta de ${proposal.source.repo} ${accept ? 'aplicada' : 'descartada'}.`;
}

export interface CloudAdminDeps extends CloudClientDeps {
  agentStayMs?: number;
}

/** Registers the cloud_* tools for the versions of a document when OAK_SERVER_URL is set; returns whether it did. */
export function registerVersionTools(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: CloudAdminDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;
  const client = new CloudClient(config, deps);
  const stay = deps.agentStayMs ?? 0;

  server.registerTool(
    'cloud_versions',
    {
      title: 'Versiones del documento',
      description: 'Lista las versiones guardadas de un documento del servidor (id, name, auto, createdAt, author; removable: la persona puede borrarla en el panel Versiones de Oak). Las automáticas las crea el servidor; las manuales las guarda la gente o cloud_save_version.',
      inputSchema: { id: DocId },
      annotations: READS,
    },
    ({ id }) =>
      attempt(async () => {
        const versions = await client.listVersions(id);
        return ok(versions.length > 0 ? json(versions) : 'No hay versiones guardadas.');
      }),
  );

  server.registerTool(
    'cloud_save_version',
    {
      title: 'Guardar versión',
      description: 'Guarda una versión con nombre del estado actual de un documento del servidor, para poder compararla o restaurarla después. Si nada cambió desde la última guardada, no guarda otra y lo dice. Un documento guarda un máximo de versiones: si está lleno, no guarda y lo dice; la persona la guarda en el panel Versiones de Oak, donde acepta reemplazar la más antigua.',
      inputSchema: { id: DocId, name: z.string().min(1).max(120).describe('Nombre de la versión.') },
      annotations: ADDS,
    },
    ({ id, name }) =>
      attempt(async () => {
        const saved = await client.saveVersion(id, name);
        return ok(
          saved.same === undefined
            ? `Versión "${name}" guardada (id ${saved.id}).`
            : `No hizo falta guardar otra: nada cambió desde la versión "${saved.same}" (id ${saved.id}), que ya tiene lo mismo.`,
        );
      }),
  );

  server.registerTool(
    'cloud_version_compare',
    {
      title: 'Comparar versión con lo actual',
      description:
        'Compara una versión guardada con el documento vivo de la sala y lista lo agregado, borrado y cambiado, igual que el panel de versiones. En documentos con páginas compara la página indicada (default: la primera).',
      inputSchema: { id: DocId, versionId: VersionId, page: z.string().optional().describe('Id de la página (solo en documentos con páginas).') },
      annotations: READS,
    },
    ({ id, versionId, page }) =>
      attempt(async () => {
        const version = await client.versionContent(id, versionId);
        const current = await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc));
        return ok(await compareDocs(version, current, page));
      }),
  );

  server.registerTool(
    'cloud_version_restore',
    {
      title: 'Restaurar versión',
      description:
        'Reemplaza el documento del servidor por el contenido de una versión guardada. Se escribe como un solo cambio en la sala (se puede deshacer con Ctrl+Z en el editor); guarda antes una versión con cloud_save_version si quieres poder volver.',
      inputSchema: { id: DocId, versionId: VersionId },
      annotations: CHANGES,
    },
    ({ id, versionId }) =>
      attempt(async () => {
        const content = await client.versionContent(id, versionId);
        return ok(
          await client.inRoom(
            id,
            AGENT_USER,
            (conn) => editRoom(conn, id, [{ op: 'replace', text: serialize(content, docFormatOf(conn.doc.getMap(DOC_META))) }]),
            stay,
          ),
        );
      }),
  );

  return true;
}

/** Registers the cloud_* tools for versions, proposals and teams when OAK_SERVER_URL is set; returns whether it did. */
export function registerCloudAdminTools(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: CloudAdminDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;
  const client = new CloudClient(config, deps);
  const stay = deps.agentStayMs ?? 0;

  registerVersionTools(server, env, deps);

  server.registerTool(
    'cloud_proposals',
    {
      title: 'Propuestas pendientes',
      description:
        'Muestra la propuesta del conector pendiente en un documento (repo, commit, agregados, borrados, cambiados). Sin id revisa todos los documentos que puedes editar y lista los que tienen una.',
      inputSchema: { id: DocId.optional() },
    },
    ({ id }) =>
      attempt(async () => {
        if (id !== undefined) {
          const proposal = await client.inRoom(id, undefined, proposalOf);
          return ok(proposal ? json(summaryOf(proposal)) : `${id}: no hay una propuesta pendiente.`);
        }
        const found: Array<{ id: string; title: string } & ReturnType<typeof summaryOf>> = [];
        for (const doc of (await client.listDocs()).filter((d) => EDIT_ROLES.has(d.role))) {
          const proposal = await client.inRoom(doc.id, undefined, proposalOf);
          if (proposal) found.push({ id: doc.id, title: doc.title, ...summaryOf(proposal) });
        }
        return ok(found.length > 0 ? json(found) : 'No hay propuestas pendientes.');
      }),
  );

  server.registerTool(
    'cloud_proposal_accept',
    {
      title: 'Aplicar propuesta',
      description: 'Aplica la propuesta pendiente del conector al documento: solo entra lo que el conector cambió, lo que la gente hizo después se conserva. Hace falta permiso de edición.',
      inputSchema: { id: DocId },
    },
    ({ id }) => attempt(async () => ok(await client.inRoom(id, AGENT_USER, (conn) => settle(conn, id, true), stay))),
  );

  server.registerTool(
    'cloud_proposal_reject',
    {
      title: 'Descartar propuesta',
      description: 'Descarta la propuesta pendiente del conector sin tocar el documento. Hace falta permiso de edición.',
      inputSchema: { id: DocId },
    },
    ({ id }) => attempt(async () => ok(await client.inRoom(id, AGENT_USER, (conn) => settle(conn, id, false), stay))),
  );

  server.registerTool(
    'cloud_teams',
    {
      title: 'Equipos',
      description: 'Lista los equipos a los que perteneces en el servidor (id, name, role, members, createdAt).',
      inputSchema: {},
    },
    () =>
      attempt(async () => {
        const teams = await client.listTeams();
        return ok(teams.length > 0 ? json(teams) : 'No perteneces a ningún equipo.');
      }),
  );

  server.registerTool(
    'cloud_team_members',
    {
      title: 'Miembros de un equipo',
      description: 'Lista los miembros de un equipo (id, name, kind, role, joinedAt).',
      inputSchema: { teamId: z.string().min(1).describe('Id del equipo (cloud_teams).') },
    },
    ({ teamId }) =>
      attempt(async () => {
        const members = await client.teamMembers(teamId);
        return ok(members.length > 0 ? json(members) : 'El equipo no tiene miembros.');
      }),
  );

  return true;
}
