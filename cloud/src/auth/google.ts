import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FetchFn, GoogleConfig } from '../config.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

const TokenSchema = z.object({ access_token: z.string().min(1) });
const ProfileSchema = z.object({
  sub: z.string().min(1),
  name: z.string().optional(),
  email: z.string().optional(),
  picture: z.string().optional(),
});
export type GoogleProfile = z.infer<typeof ProfileSchema>;

export class GoogleError extends Error {}

/** The PKCE S256 challenge of a code verifier. */
export const codeChallenge = (verifier: string): string => createHash('sha256').update(verifier).digest('base64url');

/** The OAuth 2 authorization-code flow with PKCE against Google, with plain fetch. */
export class GoogleAuth {
  constructor(
    private readonly config: GoogleConfig,
    private readonly fetchFn: FetchFn,
  ) {}

  authUrl(redirectUri: string, state: string, verifier: string): string {
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return `${AUTH_URL}?${params.toString()}`;
  }

  async profile(code: string, redirectUri: string, verifier: string): Promise<GoogleProfile> {
    const tokenRes = await this.fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        code_verifier: verifier,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenRes.ok) throw new GoogleError(`Google rechazó el código (${tokenRes.status}).`);
    const token = TokenSchema.parse(await tokenRes.json());
    const infoRes = await this.fetchFn(USERINFO_URL, { headers: { authorization: `Bearer ${token.access_token}` } });
    if (!infoRes.ok) throw new GoogleError(`Google no devolvió el perfil (${infoRes.status}).`);
    return ProfileSchema.parse(await infoRes.json());
  }
}
