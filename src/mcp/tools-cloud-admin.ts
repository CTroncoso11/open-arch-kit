import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as Y from 'yjs';
import { z } from 'zod';
import { AGENT_USER, CloudClient, cloudConfigFromEnv, type CloudClientDeps, type DocConnection } from '../cloud-client.js';
import { aspectName, diffDocs, isDiffable, withDefinitions, type DiffBoxes, type DiffItem, type DocDiff } from '../model/diff.js';
import { fourChanges } from '../model/four-diff.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { viewOf } from 'oak-format/engine/model/pages.js';
import { DOC_META, docFormatOf, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { acceptProposal, discardProposal, readProposal, type ConnectorProposal } from '../sync/proposal.js';
import { viewBoxes } from './boxes.js';
import { serialize } from '../doc-text.js';
import { ADDS, CHANGES, READS } from './annotations.js';
import { attempt, ok, type Data } from './result.js';
import { DocId } from './tools-cloud.js';
import { editRoom } from './room-edit.js';

const sync = jsonSync(Y);
const AGENT_ORIGIN = 'agent';
const EDIT_ROLES: ReadonlySet<string> = new Set(['owner', 'edit']);
const VersionId = z.string().min(1).describe('Id of the version (cloud_versions).');

/** A row of the server without the fields that it has empty. */
const filled = (row: object): Data => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined));

function viewDoc(doc: JsonObject, page: string | undefined): ResolvedDoc {
  const view = viewOf(doc, page);
  if (!view) throw new Error(`There is no page "${page ?? ''}".`);
  if (view.kind === 'file') throw new Error(`The page "${view.page.id}" is a separate file: it is not compared from the cloud.`);
  return resolveLook(view.doc, definitionsFor(doc, page));
}

interface Comparison {
  /** Only a graph diagram has a list of differences. */
  comparable?: false;
  summary?: Record<DiffItem['status'], number>;
  items?: (Pick<DiffItem, 'status' | 'target' | 'label'> & { aspects: string[] })[];
  /** How many steps come, go or change, and the names of what they use that changed. */
  animation?: Data;
  definitions?: string[];
}

function animationData({ added, removed, changed, settings, motions, packets, icons, fresh, gone }: NonNullable<DocDiff['animation']>): Data {
  return { steps: { added, removed, changed }, settingsChanged: settings, motions, packets, icons, added: fresh, removed: gone };
}

const comparisonOf = ({ added, removed, changed, items, animation, definitions }: DocDiff): Comparison => ({
  summary: { added, removed, changed },
  items: items.map(({ status, target, label, aspects }) => ({ status, target, label, aspects: aspects.map(aspectName) })),
  ...(animation ? { animation: animationData(animation) } : {}),
  ...(definitions ? { definitions } : {}),
});

/** Server render of the two sides, as the agent aligns with: elements the document does not pin count as moved by where they are drawn. */
async function diffBoxes(version: JsonObject, current: JsonObject, page: string | undefined): Promise<DiffBoxes> {
  try {
    return { before: await viewBoxes(version, page), after: await viewBoxes(current, page) };
  } catch {
    return {};
  }
}

export async function compareDocs(version: JsonObject, current: JsonObject, page?: string): Promise<Comparison> {
  const before = viewDoc(version, page);
  const after = viewDoc(current, page);
  if (!isDiffable(after)) {
    const definitions = fourChanges(version, current);
    return { comparable: false, ...(definitions.length > 0 ? { definitions } : {}) };
  }
  return comparisonOf(withDefinitions(diffDocs(before, after, await diffBoxes(version, current, page)), version, current));
}

interface ProposalData extends ReturnType<typeof summaryOf> {
  id: string;
  title?: string;
}

function summaryOf(proposal: ConnectorProposal) {
  const { repo, commit, at } = proposal.source;
  return {
    repo,
    ...(commit === undefined ? {} : { commit }),
    at,
    ...proposal.summary,
    applicable: proposal.base !== undefined && proposal.content !== undefined,
  };
}

const proposalOf = (conn: DocConnection): ConnectorProposal | undefined => readProposal(conn.doc);

interface Settled {
  id: string;
  proposal: 'accepted' | 'rejected' | 'none' | 'too_large';
  repo?: string;
}

/** Applies or discards the room's pending proposal as the agent and waits for the server to have it. */
async function settle(conn: DocConnection, id: string, accept: boolean): Promise<Settled> {
  const proposal = proposalOf(conn);
  if (!proposal) return { id, proposal: 'none' };
  const { repo } = proposal.source;
  if (accept) {
    if (!acceptProposal(conn.doc, AGENT_ORIGIN)) return { id, proposal: 'too_large', repo };
  } else {
    discardProposal(conn.doc, AGENT_ORIGIN);
  }
  await conn.flush();
  return { id, proposal: accept ? 'accepted' : 'rejected', repo };
}

interface CloudAdminDeps extends CloudClientDeps {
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
      title: 'Versions of a document',
      description: 'Lists the saved versions of a document of the server, as versions (id, name, auto, createdAt, author; removable: the person can delete it in the Versions panel of Oak). The automatic ones are created by the server; the manual ones are saved by people or by cloud_save_version.',
      inputSchema: { id: DocId },
      annotations: READS,
    },
    ({ id }) =>
      attempt(async () => ok({ versions: (await client.listVersions(id)).map(filled) })),
  );

  server.registerTool(
    'cloud_save_version',
    {
      title: 'Save a version',
      description: 'Saves a version with a name of the current state of a document of the server, to compare it or restore it later. If nothing changed since the last saved one, it does not save another and returns saved: false with sameAs, the version that already has the same. A document keeps a maximum of versions: if it is full, it does not save and the error says so; the person saves it in the Versions panel of Oak, where they accept to replace the oldest one.',
      inputSchema: { id: DocId, name: z.string().min(1).max(120).describe('Name of the version.') },
      annotations: ADDS,
    },
    ({ id, name }) =>
      attempt(async () => {
        const saved = await client.saveVersion(id, name);
        return ok(saved.same === undefined ? { id: saved.id, name, saved: true } : { saved: false, sameAs: { id: saved.id, name: saved.same } });
      }),
  );

  server.registerTool(
    'cloud_version_compare',
    {
      title: 'Compare a version with the current document',
      description:
        'Compares a saved version with the live document of the room and lists what was added, removed and changed, the same as the versions panel: summary has the counts, and each of items its status, target, label and aspects (what changed of it). animation is what changed in the movement, and definitions, in the constants, templates, transitions, effects and packages. With comparable: false the document is not a graph diagram and has no list of differences. In documents with pages it compares the given page (default: the first one).',
      inputSchema: { id: DocId, versionId: VersionId, page: z.string().optional().describe('Id of the page (only in documents with pages).') },
      annotations: READS,
    },
    ({ id, versionId, page }) =>
      attempt(async () => {
        const version = await client.versionContent(id, versionId);
        const current = await client.inRoom(id, undefined, (conn) => sync.readDoc(conn.doc));
        return ok({ ...(await compareDocs(version, current, page)) });
      }),
  );

  server.registerTool(
    'cloud_version_restore',
    {
      title: 'Restore a version',
      description:
        'Replaces the document of the server with the content of a saved version. It is written as one single change in the room (it can be undone with Ctrl+Z in the editor); save a version before with cloud_save_version if you want to be able to go back.',
      inputSchema: { id: DocId, versionId: VersionId },
      annotations: CHANGES,
    },
    ({ id, versionId }) =>
      attempt(async () => {
        const content = await client.versionContent(id, versionId);
        const restored = await client.inRoom(
          id,
          AGENT_USER,
          (conn) => editRoom(conn, id, [{ op: 'replace', text: serialize(content, docFormatOf(conn.doc.getMap(DOC_META))) }]),
          stay,
        );
        return ok({ ...restored });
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
      title: 'Pending proposals',
      description:
        'Gives the pending proposal of the connector in a document, as proposals (repo, commit, at, added, removed, changed; applicable: false when it is too large to apply from here). Without id it looks at all the documents that you can edit and lists the ones that have one.',
      inputSchema: { id: DocId.optional() },
    },
    ({ id }) =>
      attempt(async () => {
        if (id !== undefined) {
          const proposal = await client.inRoom(id, undefined, proposalOf);
          return ok({ proposals: proposal ? [{ id, ...summaryOf(proposal) }] : [] });
        }
        const proposals: ProposalData[] = [];
        for (const doc of (await client.listDocs()).filter((d) => EDIT_ROLES.has(d.role))) {
          const proposal = await client.inRoom(doc.id, undefined, proposalOf);
          if (proposal) proposals.push({ id: doc.id, title: doc.title, ...summaryOf(proposal) });
        }
        return ok({ proposals });
      }),
  );

  server.registerTool(
    'cloud_proposal_accept',
    {
      title: 'Apply a proposal',
      description: 'Applies the pending proposal of the connector to the document: only what the connector changed goes in, and what people did later is kept. Edit permission is needed. It returns proposal: "accepted", "none" when there was none pending, or "too_large" when it was too large to carry its content: then the person applies it from the panel.',
      inputSchema: { id: DocId },
    },
    ({ id }) => attempt(async () => ok({ ...(await client.inRoom(id, AGENT_USER, (conn) => settle(conn, id, true), stay)) })),
  );

  server.registerTool(
    'cloud_proposal_reject',
    {
      title: 'Discard a proposal',
      description: 'Discards the pending proposal of the connector without touching the document. Edit permission is needed. It returns proposal: "rejected", or "none" when there was none pending.',
      inputSchema: { id: DocId },
    },
    ({ id }) => attempt(async () => ok({ ...(await client.inRoom(id, AGENT_USER, (conn) => settle(conn, id, false), stay)) })),
  );

  server.registerTool(
    'cloud_teams',
    {
      title: 'Teams',
      description: 'Lists the teams that you belong to in the server, as teams (id, name, role, members, createdAt).',
      inputSchema: {},
    },
    () =>
      attempt(async () => ok({ teams: await client.listTeams() })),
  );

  server.registerTool(
    'cloud_team_members',
    {
      title: 'Members of a team',
      description: 'Lists the members of a team, as members (id, name, kind, role, joinedAt).',
      inputSchema: { teamId: z.string().min(1).describe('Id of the team (cloud_teams).') },
    },
    ({ teamId }) =>
      attempt(async () => ok({ members: (await client.teamMembers(teamId)).map(filled) })),
  );

  return true;
}
