import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { ConnectionsService } from '../connections/connections.service.js';
import { DB, type Db } from '../db/client.js';
import { apiTokens, documents, sessions } from '../db/schema.js';
import { EventsService } from '../events/events.service.js';
import { errorMessage } from '../http.js';
import { GrantsService } from '../oauth/grants.service.js';
import { deleteAccounts, signAnonymous } from '../packages/account.js';
import { RoomsService } from '../sync/rooms.service.js';
import { TeamsService } from '../teams/teams.service.js';
import { apiSessionKey, type Session } from './sessions.service.js';

/** Deletes an account at the request of its person. */
@Injectable()
export class AccountService {
  private readonly logger = new Logger('account');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(TeamsService) private readonly teams: TeamsService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(GrantsService) private readonly grants: GrantsService,
  ) {}

  /**
   * Deletes the account with its own diagrams, sessions, tokens, connections and packages that are not public. The
   * diagrams of its teams go to an admin that stays. 409, with nothing changed, while a team depends on this account.
   * After a failure in the middle, asking again goes on with what is left.
   */
  async remove({ user }: Session): Promise<void> {
    if (user.kind !== 'google') throw new ForbiddenException(cloudTexts().auth.accountGoogleOnly);
    await this.teams.leaveAll(user.id);
    await this.connections.disconnectAll(user.id);
    const [own, browsers, tokens] = await Promise.all([
      this.db.select({ id: documents.id }).from(documents).where(eq(documents.ownerId, user.id)),
      this.db.select({ token: sessions.token }).from(sessions).where(eq(sessions.userId, user.id)),
      this.db.select({ id: apiTokens.id }).from(apiTokens).where(eq(apiTokens.userId, user.id)),
    ]);
    const docIds = own.map(({ id }) => id);
    await this.events.aroundDocs(docIds, () => this.rooms.evictAround(docIds, () => deleteAccounts(this.db, [user.id])));
    const keys = new Set([...browsers.map(({ token }) => token), ...tokens.map(({ id }) => apiSessionKey(id))]);
    this.rooms.kick((peer) => keys.has(peer.sessionToken));
    for (const key of keys) this.events.end(key);
    await this.grants.closeAccounts([user.id]);
    // It can take seconds and nobody waits for it: what it does not finish, the hourly cleanup does.
    signAnonymous(this.db).catch((err: unknown) => this.logger.warn(`Quedan paquetes por firmar sin nombre: ${errorMessage(err)}`));
  }
}
