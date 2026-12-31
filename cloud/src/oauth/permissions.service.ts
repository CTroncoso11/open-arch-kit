import { ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AppAnswer, AppRequest } from '../../../src/connect/contract.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { networksOf } from '../../../src/private-address.js';
import { remoteMcpTexts } from '../../../src/i18n/remote-mcp.js';
import { codeChallenge } from '../provider-login.js';
import type { UserRow } from '../db/schema.js';
import { hashToken } from '../auth/tokens.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { newToken } from '../ids.js';
import { ClientsService, type AppClient } from './clients.service.js';
import { OauthError } from './oauth-error.js';
import { isLocalRedirect } from './redirects.js';
import { WaitingList } from './waiting-list.js';

const PERSON_MS = 10 * 60_000;
const CODE_MS = 60_000;

/** What an app asks for when it sends the person here, already checked. */
export interface Permission {
  client: AppClient;
  redirectUri: string;
  challenge: string;
  resource: string;
  issuer: string;
  state?: string;
}

interface Code {
  permission: Permission;
  user: UserRow;
  isTaken: boolean;
  /** Somebody came with it again after it was taken. */
  isRepeated: boolean;
  /** The connection it was changed for: the same code again means that somebody else has it. */
  grantId?: string;
}

interface Redemption {
  permission: Permission;
  user: UserRow;
  /** Notes what the code was changed for. False when the code came again in the meantime: then the connection must go. */
  done(grantId: string): boolean;
}

/** Back to the app, with the answer and with who gives it. */
export function backTo({ redirectUri, issuer, state }: Pick<Permission, 'redirectUri' | 'issuer' | 'state'>, answer: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries({ ...answer, ...(state !== undefined && { state }), iss: issuer })) url.searchParams.set(name, value);
  return url.href;
}

/**
 * The permission of a person for an app: it waits here while the editor asks, and then it is a code that the app
 * changes once for its tokens. It lives in memory: after a restart, the person connects again.
 */
@Injectable()
export class PermissionsService {
  /** By the address that asks. */
  private readonly pending: WaitingList<Permission>;
  /** By the person who said yes. */
  private readonly codes: WaitingList<Code>;

  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(ClientsService) private readonly clients: ClientsService,
  ) {
    const { appRequestsPerIp, appRequestsPerSite, appRequests: all } = config.limits;
    this.pending = new WaitingList({ each: [appRequestsPerIp, appRequestsPerSite], all });
    this.codes = new WaitingList({ each: [appRequestsPerIp], all });
  }

  /** The id of the request, unless too many wait already. */
  ask(permission: Permission, ip: string, now = Date.now()): string | undefined {
    const id = newToken();
    return this.pending.add(id, { value: permission, owners: networksOf(ip), expiresAt: now + PERSON_MS }, now) ? id : undefined;
  }

  find(id: string, now = Date.now()): AppRequest {
    const { client, redirectUri } = this.open(id, now);
    return { app: client.name, ...(client.site !== undefined && { site: client.site }), returnsTo: new URL(redirectUri).host, isLocal: isLocalRedirect(redirectUri) };
  }

  async approve(id: string, user: UserRow, now = Date.now()): Promise<AppAnswer> {
    const permission = this.open(id, now);
    if (user.kind === 'guest' && this.config.google) throw new ForbiddenException(remoteMcpTexts().guestRefused);
    const code = newToken();
    if (!this.codes.add(hashToken(code), { value: { permission, user, isTaken: false, isRepeated: false }, owners: [user.id], expiresAt: now + CODE_MS }, now)) throw new HttpException(cloudTexts().http.tooManyRequests, HttpStatus.TOO_MANY_REQUESTS);
    this.pending.delete(id);
    await this.clients.noteUsed(permission.client.id);
    return { redirect: backTo(permission, { code }) };
  }

  refuse(id: string, now = Date.now()): AppAnswer {
    const permission = this.open(id, now);
    this.pending.delete(id);
    return { redirect: backTo(permission, { error: 'access_denied' }) };
  }

  /** The permission behind a code, once. `onStolen` gets the connection that a repeated code had made. */
  async redeem(sent: { code: string; clientId: string; redirectUri: string; verifier: string; resource?: string }, onStolen: (grantId: string) => Promise<void>, now = Date.now()): Promise<Redemption> {
    const hash = hashToken(sent.code);
    const found = this.codes.find(hash, now);
    const refusal = new OauthError('invalid_grant', 'the code is wrong, expired or already used');
    if (!found) throw refusal;
    if (found.isTaken) {
      found.isRepeated = true;
      if (found.grantId !== undefined) await onStolen(found.grantId);
      throw refusal;
    }
    found.isTaken = true;
    const { permission, user } = found;
    const isRight = permission.client.id === sent.clientId && permission.redirectUri === sent.redirectUri && permission.challenge === codeChallenge(sent.verifier);
    if (!isRight) throw refusal;
    if (sent.resource !== undefined && sent.resource !== permission.resource) throw new OauthError('invalid_target', 'resource');
    const done = (grantId: string): boolean => {
      found.grantId = grantId;
      this.codes.keepUntil(hash, now + PERSON_MS);
      return !found.isRepeated;
    };
    return { permission, user, done };
  }

  private open(id: string, now: number): Permission {
    const found = this.pending.find(id, now);
    if (!found) throw new NotFoundException(remoteMcpTexts().requestGone);
    return found;
  }
}
