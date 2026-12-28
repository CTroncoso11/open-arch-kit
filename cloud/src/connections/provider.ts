import type { SendTarget } from '../../../src/cloud-api.js';

export interface Granted {
  access: string;
  refresh: string | null;
  workspace: string | null;
}

export type ProviderErrorKind = 'expired' | 'noPage' | 'refused' | 'busy' | 'down' | 'unsure';

/** A refusal of the other place; its message carries only the status and the place's own error code. */
export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface Provider {
  authUrl(redirectUri: string, state: string): string;
  exchange(code: string, redirectUri: string): Promise<Granted>;
  refresh(refreshToken: string): Promise<Granted | undefined>;
  revoke(token: string): Promise<void>;
  targets(access: string, query: string): Promise<SendTarget[]>;
  append(access: string, target: string, url: string): Promise<void>;
}
