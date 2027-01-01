import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { cloudConfigFromEnv, type CloudConfig } from '../cloud-client.js';
import { LINK_KINDS, runLink, type LinkedDoc, type LinkOptions, type LinkResult } from '../link/index.js';
import { attempt, ok, type Data } from './result.js';

export interface LinkToolDeps {
  /** Runs the connector; tests pass a stand-in. */
  runLink?: (options: LinkOptions) => Promise<LinkResult>;
}

type LinkRepoArgs = Pick<LinkOptions, 'repo' | 'only' | 'watch' | 'propose'>;

type DocStatus = 'created' | 'updated' | 'proposed' | 'unchanged' | 'unreadable' | 'obsolete';

function statusOf({ created, unreadable, proposed }: LinkedDoc): DocStatus {
  if (created) return 'created';
  if (unreadable) return 'unreadable';
  if (proposed === undefined) return 'updated';
  return proposed > 0 ? 'proposed' : 'unchanged';
}

function linkedData({ repo, commit, docs, obsolete, warning }: LinkResult, server: string): Data {
  const documents = [
    ...docs.map((doc) => ({ id: doc.id, title: doc.title, status: statusOf(doc), ...(doc.proposed ? { changes: doc.proposed } : {}) })),
    ...obsolete.map(({ id, title }) => ({ id, title, status: 'obsolete' as const })),
  ];
  const counts: Partial<Record<DocStatus, number>> = {};
  for (const { status } of documents) counts[status] = (counts[status] ?? 0) + 1;
  return { repo, ...(commit === undefined ? {} : { commit }), server, counts, documents, ...(warning === undefined ? {} : { warnings: [{ message: warning }] }) };
}

async function linkRepo(config: CloudConfig, run: (options: LinkOptions) => Promise<LinkResult>, args: LinkRepoArgs): Promise<Data> {
  const options: LinkOptions = { ...args, to: config.url, ...(config.token !== undefined && { token: config.token }) };
  const running = run(options);
  if (!args.watch) return linkedData(await running, config.url);
  running.catch((err: unknown) => console.error(`cloud_link_repo (watch): ${err instanceof Error ? err.message : String(err)}`));
  return { repo: args.repo, server: config.url, watching: true, mode: args.propose === false ? 'apply' : 'propose' };
}

/** Registers the connector, which reads a repository of this computer: never on a server. Returns whether it did. */
export function registerCloudLinkTool(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: LinkToolDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;

  server.registerTool(
    'cloud_link_repo',
    {
      title: 'Connect a repository',
      description:
        'Runs the local connector: it reads a repository of this computer and creates or updates in the server its diagrams of architecture, classes and data, and keeps what was done by hand. With watch it goes on when the code changes. With propose it does not change the documents that already exist: it leaves a proposal that people apply or discard in the panel. It returns documents, each with its id, title and status (created, updated, proposed with its number of changes, unchanged, unreadable: it has a mistake and nothing in it changed, so it must be opened and corrected; obsolete: the code no longer has it), and counts by status. documents is [] when the code has nothing of what was asked. With watch it returns at once, with watching: true and mode: "propose" (each change of the code leaves in each document a proposal to apply or discard in the panel) or "apply" (it updates the documents).',
      inputSchema: {
        repo: z.string().min(1).describe('Absolute path of the repository.'),
        only: z.enum(LINK_KINDS).optional().describe('Only architecture (arch), classes (classes) or data (er). Default: all.'),
        watch: z.boolean().default(false).describe('Goes on updating when files or the commit change (default false).'),
        propose: z.boolean().optional().describe('Leaves proposals instead of changing the documents (default: true with watch, false without watch).'),
      },
    },
    (args) => attempt(async () => ok(await linkRepo(config, deps.runLink ?? runLink, args))),
  );

  return true;
}
