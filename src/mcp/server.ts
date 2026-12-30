import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { cloudConfigFromEnv } from '../cloud-client.js';
import { packageVersion } from '../root.js';
import { instructions } from './instructions.js';
import { registerPromptsAndResources } from './prompts.js';
import { toolModeFrom } from './tool-mode.js';
import { registerCanvasTools } from './tools-canvas.js';
import { registerCatalogTools } from './tools-catalog.js';
import { registerCloudTools, type CloudToolDeps } from './tools-cloud.js';
import { registerCloudAdminTools } from './tools-cloud-admin.js';
import { registerCloudDocTools } from './tools-cloud-docs.js';
import { registerCloudLinkTool, type LinkToolDeps } from './tools-cloud-link.js';
import { registerCodeTools } from './tools-code.js';
import { registerCommandHelp } from './tools-command-help.js';
import { registerCommandTools } from './tools-commands.js';
import { registerCommentTools } from './tools-comments.js';
import { registerDbTools } from './tools-db.js';
import { registerFileTools } from './tools-files.js';
import { registerLintTools } from './tools-lint.js';
import { registerRenderTools } from './tools-render.js';

/** The server with the tools that go with its environment: the account of the person, or the files of this computer. */
export function createMcpServer(env: NodeJS.ProcessEnv = process.env, deps: CloudToolDeps & LinkToolDeps = {}): McpServer {
  const mode = toolModeFrom(env);
  const server = new McpServer({ name: 'open-arch-kit', version: packageVersion() }, { instructions: instructions(cloudConfigFromEnv(env)?.url, mode) });
  registerCatalogTools(server, mode);
  registerRenderTools(server);
  // With an account the diagrams are not files, as for the other file tools.
  if (mode.hasAll || !mode.isOnline) registerLintTools(server);
  registerCodeTools(server);
  registerFileTools(server, mode);
  registerCanvasTools(server, mode);
  registerCommandHelp(server);
  if (mode.hasAll) registerCommandTools(server);
  if (mode.hasAll || !mode.isOnline) registerCommentTools(server);
  registerDbTools(server);
  registerCloudTools(server, env, deps);
  registerCloudLinkTool(server, env, deps);
  registerCloudDocTools(server, env, deps);
  registerCloudAdminTools(server, env, deps);
  registerPromptsAndResources(server, mode.isOnline);
  return server;
}
