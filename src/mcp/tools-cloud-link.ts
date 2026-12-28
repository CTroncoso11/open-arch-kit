import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { cloudConfigFromEnv, type CloudConfig } from '../cloud-client.js';
import { LINK_KINDS, runLink, type LinkOptions, type LinkResult } from '../link/index.js';
import { attempt, ok } from './result.js';

export interface LinkToolDeps {
  /** Runs the connector; tests pass a stand-in. */
  runLink?: (options: LinkOptions) => Promise<LinkResult>;
}

type LinkRepoArgs = Pick<LinkOptions, 'repo' | 'only' | 'watch' | 'propose'>;

async function linkRepo(config: CloudConfig, run: (options: LinkOptions) => Promise<LinkResult>, args: LinkRepoArgs): Promise<string> {
  const options: LinkOptions = { ...args, to: config.url, ...(config.token !== undefined && { token: config.token }) };
  const running = run(options);
  if (!args.watch) return (await running).summary;
  running.catch((err: unknown) => console.error(`cloud_link_repo (watch): ${err instanceof Error ? err.message : String(err)}`));
  const how = args.propose === false ? 'actualiza los documentos' : 'deja en cada documento una propuesta para aplicar o descartar en el panel';
  return `Conector en marcha para ${args.repo}: ${how} de ${config.url} cada vez que cambia el código.`;
}

/** Registers the connector, which reads a repository of this computer: never on a server. Returns whether it did. */
export function registerCloudLinkTool(server: McpServer, env: NodeJS.ProcessEnv = process.env, deps: LinkToolDeps = {}): boolean {
  const config = cloudConfigFromEnv(env);
  if (!config) return false;

  server.registerTool(
    'cloud_link_repo',
    {
      title: 'Conectar repositorio',
      description:
        'Corre el conector local: lee un repositorio de esta PC y crea o actualiza en el servidor sus diagramas de arquitectura, clases y datos, conservando lo hecho a mano. Con watch sigue al cambiar el código. Con propose no cambia los documentos que ya existen: deja una propuesta que la gente aplica o descarta en el panel.',
      inputSchema: {
        repo: z.string().min(1).describe('Ruta absoluta del repositorio.'),
        only: z.enum(LINK_KINDS).optional().describe('Solo arquitectura (arch), clases (classes) o datos (er). Default: todos.'),
        watch: z.boolean().default(false).describe('Sigue actualizando al cambiar archivos o el commit (default false).'),
        propose: z.boolean().optional().describe('Deja propuestas en vez de cambiar los documentos (default: true con watch, false sin watch).'),
      },
    },
    (args) => attempt(async () => ok(await linkRepo(config, deps.runLink ?? runLink, args))),
  );

  return true;
}
