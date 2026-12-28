import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import WebSocket from 'ws';
import { isObject } from '../model/index.js';
import { setAgentClientName } from '../agent-identity.js';
import { bytesOf, type CloudClientDeps, type SocketFactory } from '../cloud-client.js';
import { packageVersion } from '../root.js';
import { remoteInstructions } from './instructions.js';
import { FEW_TOOLS } from './tool-mode.js';
import { registerCatalogTools } from './tools-catalog.js';
import { registerVersionTools } from './tools-cloud-admin.js';
import { registerCloudDocTools, type CloudDocDeps } from './tools-cloud-docs.js';
import { registerCloudTools } from './tools-cloud.js';
import { registerCommandHelp } from './tools-command-help.js';
import { registerValidateTool } from './tools-validate.js';

/** The account that a request works on, already identified by the server. */
export interface RemoteCaller {
  /** The address of the editor for the person: it goes in the links. */
  publicUrl: string;
  /** The same server from inside. */
  innerUrl: string;
  /** Opens the account from inside, and only while the request lasts. */
  ticket: string;
  /** The app that asks, as the person knows it. */
  app: string;
  /** What a call needs to be allowed, as OAuth names it. */
  scope: string;
}

export interface RemoteRequest {
  headers: Record<string, string>;
  body: string;
}

export interface RemoteReply {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** Clients cut a result at about 150,000 characters, without saying so. */
const RESULT_MAX = 140_000;
/** A wait inside a request that has little time. */
const PATIENCE_MS = 3000;

const withSlash = (url: string): string => (url.endsWith('/') ? url : `${url}/`);

/** Reaches the server from inside with the addresses that the person sees. */
export function innerDeps({ publicUrl, innerUrl }: Pick<RemoteCaller, 'publicUrl' | 'innerUrl'>): CloudClientDeps {
  const swap = (url: string, from: string, to: string): string => {
    const base = withSlash(from);
    if (!url.startsWith(base)) throw new Error('La petición salió del servidor.');
    return withSlash(to) + url.slice(base.length);
  };
  const toSocket = (url: string): string => url.replace(/^http/, 'ws');
  const socket: SocketFactory = (url, headers, on) => {
    const ws = new WebSocket(swap(url, toSocket(publicUrl), toSocket(innerUrl)), { headers });
    ws.on('open', () => on.open());
    ws.on('message', (data) => on.message(bytesOf(data)));
    ws.on('close', (code) => on.close(code));
    ws.on('error', () => on.error(new Error('No se pudo entrar al documento: no existe o la persona no puede abrirlo.')));
    return { send: (data) => ws.send(data), close: () => ws.close() };
  };
  return {
    fetch: (input, init) => fetch(swap(input instanceof Request ? input.url : input.toString(), publicUrl, innerUrl), { ...init, redirect: 'error' }),
    socket,
    sleep: async (ms) => {
      if (ms > PATIENCE_MS) throw new Error(`Demasiadas peticiones seguidas en esta cuenta: espera ${Math.ceil(ms / 1000)} s y repite.`);
      await new Promise((done) => setTimeout(done, ms));
    },
  };
}

/** The server for an agent that comes over the internet: only the documents of the account and what explains how to draw. */
export function createRemoteServer({ publicUrl, ticket }: Pick<RemoteCaller, 'publicUrl' | 'ticket'>, deps: CloudDocDeps & { agentStayMs?: number }): McpServer {
  const env = { OAK_SERVER_URL: publicUrl, OAK_TOKEN: ticket };
  const server = new McpServer({ name: 'oak', title: 'Oak', version: packageVersion(), websiteUrl: publicUrl }, { instructions: remoteInstructions(publicUrl) });
  registerCatalogTools(server, { ...FEW_TOOLS, isOnline: true });
  registerValidateTool(server, false);
  registerCommandHelp(server, 'cloud_edit_doc');
  registerCloudTools(server, env, { ...deps, hasFiles: false });
  registerCloudDocTools(server, env, deps);
  registerVersionTools(server, env, deps);
  return server;
}

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max)}\n\n[Cortado: tenía ${text.length} letras. Pide una parte, por ejemplo con explain o con page.]`);

/** The parts of a result, with the text in the room that its images leave. */
function fitted(content: readonly unknown[]): unknown[] {
  const images = content.reduce<number>((sum, item) => sum + (isObject(item) && item.type === 'image' && typeof item.data === 'string' ? item.data.length : 0), 0);
  return content.map((item) => (isObject(item) && item.type === 'text' && typeof item.text === 'string' ? { ...item, text: cut(item.text, Math.max(0, RESULT_MAX - images)) } : item));
}

/** The answer as the clients take it: no longer than they read, and each tool with what it asks of the account. */
function forClient(body: string, scope: string): string {
  const message: unknown = JSON.parse(body);
  if (!isObject(message) || !isObject(message.result)) return body;
  const { content, tools } = message.result;
  if (Array.isArray(content)) return JSON.stringify({ ...message, result: { ...message.result, content: fitted(content) } });
  if (!Array.isArray(tools)) return body;
  const securitySchemes = [{ type: 'oauth2', scopes: [scope] }];
  const named = tools.map((tool: unknown) => (isObject(tool) ? { ...tool, securitySchemes, _meta: { ...(isObject(tool._meta) ? tool._meta : {}), securitySchemes } } : tool));
  return JSON.stringify({ ...message, result: { ...message.result, tools: named } });
}

/** Answers one MCP request from start to end, and keeps nothing for the next one. */
export async function answerRemote({ headers, body }: RemoteRequest, caller: RemoteCaller, look: CloudDocDeps['look']): Promise<RemoteReply> {
  setAgentClientName(caller.app);
  const server = createRemoteServer(caller, { ...innerDeps(caller), look });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const res = await transport.handleRequest(new Request(new URL('mcp', withSlash(caller.publicUrl)), { method: 'POST', headers, body }));
    const text = await res.text();
    const type = res.headers.get('content-type');
    return { status: res.status, headers: type ? { 'content-type': type } : {}, body: text && forClient(text, caller.scope) };
  } finally {
    await server.close();
  }
}
