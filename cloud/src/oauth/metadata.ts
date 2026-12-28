import type { OAuthMetadata, OAuthProtectedResourceMetadata } from '@modelcontextprotocol/sdk/shared/auth.js';

/** The only permission there is: to work on the diagrams of the account. */
export const SCOPE = 'diagrams';
export const MCP_PATH = '/mcp';
export const RESOURCE_METADATA = '/.well-known/oauth-protected-resource';
export const SERVER_METADATA = '/.well-known/oauth-authorization-server';

/** The address of the MCP server: what a person adds in the app, and what the tokens are for. */
export const resourceOf = (origin: string): string => `${origin}${MCP_PATH}`;

export const resourceMetadata = (origin: string): OAuthProtectedResourceMetadata => ({
  resource: resourceOf(origin),
  authorization_servers: [origin],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'Oak',
});

export const serverMetadata = (origin: string): OAuthMetadata => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
  revocation_endpoint: `${origin}/oauth/revoke`,
  scopes_supported: [SCOPE],
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  code_challenge_methods_supported: ['S256'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

/** What a caller without a good token gets, to know where to ask for one. */
export const challenge = (origin: string, isWrong: boolean): string =>
  `Bearer ${isWrong ? 'error="invalid_token", ' : ''}resource_metadata="${origin}${RESOURCE_METADATA}${MCP_PATH}", scope="${SCOPE}"`;
