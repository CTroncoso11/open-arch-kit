import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Client } from './helpers.js';

export const CALLBACK = 'http://localhost:33418/callback';

/** An app like Claude Code or claude.ai, with the OAuth client of the MCP SDK. */
export class App implements OAuthClientProvider {
  information?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  /** The page where the person has to go. */
  asked?: URL;
  private verifier = '';

  constructor(
    readonly redirectUrl = CALLBACK,
    readonly name = 'Pruebas',
    /** The document that says who the app is; without one, the app registers itself. */
    readonly clientMetadataUrl?: string,
  ) {}

  get clientMetadata(): OAuthClientMetadata {
    return { client_name: this.name, redirect_uris: [this.redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
  }
  state = (): string => 'estado-1';
  clientInformation = (): OAuthClientInformationMixed | undefined => this.information;
  saveClientInformation(information: OAuthClientInformationMixed): void {
    this.information = information;
  }
  tokens = (): OAuthTokens | undefined => this.saved;
  saveTokens(tokens: OAuthTokens): void {
    this.saved = tokens;
  }
  redirectToAuthorization(url: URL): void {
    this.asked = url;
  }
  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }
  codeVerifier = (): string => this.verifier;
}

/** Opens the page of the app in the browser of the person; returns the id of the request that the editor shows. */
export async function openRequest(browser: Client, page: URL): Promise<string> {
  const res = await browser.send('GET', `${page.pathname}${page.search}`);
  const where = res.headers.get('location') ?? '';
  const id = where.split('/#/a/')[1];
  if (res.status !== 302 || !id) throw new Error(`${res.status} ${where}: ${await res.text()}`);
  return id;
}

/** The person says yes; returns where the browser goes back. */
export async function approve(browser: Client, page: URL): Promise<URL> {
  const id = await openRequest(browser, page);
  const { redirect } = await browser.json<{ redirect: string }>('POST', `/api/cloud/app-requests/${id}/approve`);
  return new URL(redirect);
}

/** The whole way of an app into the account of `browser`. */
export async function connectApp(browser: Client, app = new App()): Promise<App> {
  const serverUrl = `${browser.base}/mcp`;
  if ((await auth(app, { serverUrl })) !== 'REDIRECT' || !app.asked) throw new Error('La app no pidió permiso.');
  const authorizationCode = (await approve(browser, app.asked)).searchParams.get('code') ?? '';
  if ((await auth(app, { serverUrl, authorizationCode })) !== 'AUTHORIZED') throw new Error('La app no entró.');
  return app;
}

export async function openMcp(base: string, app: App): Promise<McpClient> {
  const client = new McpClient({ name: 'pruebas', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { authProvider: app }));
  return client;
}

export async function call(client: McpClient, name: string, args: Record<string, unknown> = {}): Promise<CallToolResult> {
  return CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
}
export const textOf = (res: CallToolResult): string => res.content.map((item) => (item.type === 'text' ? item.text : '')).join('');
