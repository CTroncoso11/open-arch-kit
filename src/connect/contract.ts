import { z } from 'zod';

/** What `connect` and the MCP clients need to know about each other, shared by the CLI, the server and the editor. */
export const PACKAGE = 'open-arch-kit';
export const ONLINE_EDITOR = 'https://editor.openarchkit.dev';

/** The agents `connect` sets up on its own; `other` is a client whose settings the user edits by hand. */
export const AGENTS = ['claude', 'codex', 'cursor', 'other'] as const;
export const AgentSchema = z.enum(AGENTS);
export type Agent = z.infer<typeof AgentSchema>;
export const AGENT_NAMES: Record<Agent, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', other: 'MCP' };

export const MAX_COMPUTER = 60;
export const ConnectRequestSchema = z.object({ agents: z.array(AgentSchema).min(1).max(AGENTS.length), computer: z.string().trim().max(MAX_COMPUTER) });
export type ConnectRequest = z.infer<typeof ConnectRequestSchema>;

/** `device` is the secret of the terminal that asked; `code` is what the user compares and approves in the browser, within `seconds`. */
export const ConnectStartedSchema = z.object({ device: z.string(), code: z.string(), seconds: z.number() });
export type ConnectStarted = z.infer<typeof ConnectStartedSchema>;

export const ConnectClaimSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('waiting') }),
  z.object({ state: z.literal('approved'), tokens: z.partialRecord(AgentSchema, z.string()) }),
]);
export type ConnectClaim = z.infer<typeof ConnectClaimSchema>;

/** What the editor shows before an app of the internet (claude.ai, ChatGPT) gets into an account. */
export const AppRequestSchema = z.object({
  /** The name that the app gives itself. */
  app: z.string(),
  /** The site that answers for the app; missing when nobody does, and the name is only what it says. */
  site: z.string().optional(),
  /** Where the browser goes back. */
  returnsTo: z.string(),
  /** The app is a program on the computer of the person. */
  isLocal: z.boolean(),
});
export type AppRequest = z.infer<typeof AppRequestSchema>;

/** Where the browser goes after the answer. */
export const AppAnswerSchema = z.object({ redirect: z.url({ protocol: /^https?$/ }) });
export type AppAnswer = z.infer<typeof AppAnswerSchema>;

export const APP_REQUESTS = '/app-requests';
export const appRequestPath = (id: string): string => `${APP_REQUESTS}/${encodeURIComponent(id)}`;
/** The page of the editor where the person answers. */
export const appRequestHash = (id: string): string => `#/a/${encodeURIComponent(id)}`;

export interface McpServerEntry {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/** How an agent starts the MCP server. Without `@latest`, npx would keep the first version it got. */
export function mcpEntry(server: { url?: string; token?: string }): McpServerEntry {
  const env = { ...(server.url ? { OAK_SERVER_URL: server.url } : {}), ...(server.token ? { OAK_TOKEN: server.token } : {}) };
  return { command: 'npx', args: ['-y', `${PACKAGE}@latest`, 'mcp'], ...(Object.keys(env).length > 0 ? { env } : {}) };
}

/** The line that connects the agents of a computer to an editor: `url` is its address, or undefined for local files. */
export function connectCommand(url: string | undefined): string {
  const where = url === undefined ? ' --local' : url === ONLINE_EDITOR ? '' : ` --to ${url}`;
  return `npx -y ${PACKAGE}@latest connect${where}`;
}
