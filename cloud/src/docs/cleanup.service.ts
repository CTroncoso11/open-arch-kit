import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, gt, inArray, lt, lte, notExists, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/client.js';
import { documents, invites, sessionAccess, sessions, shareLinks, users, versions } from '../db/schema.js';
import { GrantsService } from '../oauth/grants.service.js';
import { deleteAccounts } from '../packages/account.js';
import { PackagesService } from '../packages/packages.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { AccessService } from './access.service.js';

export interface CleanupResult {
  documents: number;
  sessions: number;
  versions: number;
  guests: number;
}

/** Automatic versions always kept per document; older ones are thinned to the last of each day. */
export const KEEP_AUTO_VERSIONS = 48;

/**
 * Every minute: live connections of sessions, links and documents that just expired close. Every hour: expired
 * documents (and all their history), expired sessions, team invites and connected apps, guests left with neither, and old automatic versions go.
 */
@Injectable()
export class CleanupService {
  private readonly logger = new Logger('cleanup');
  /** Expiries up to this moment were already enforced on live connections. */
  private enforcedUntil = new Date();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(GrantsService) private readonly grants: GrantsService,
    @Inject(PackagesService) private readonly packages: PackagesService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async minutely(): Promise<void> {
    await this.enforce();
  }

  /**
   * Closes what expired since the last pass: rooms of expired documents, connections of expired sessions, and
   * connections above the role a session keeps once one of its links expired.
   */
  async enforce(now = new Date()): Promise<number> {
    const from = this.enforcedUntil;
    if (now <= from) return 0;
    this.enforcedUntil = now;
    const docs = await this.db.select({ id: documents.id }).from(documents).where(and(gt(documents.expiresAt, from), lte(documents.expiresAt, now)));
    for (const { id } of docs) await this.rooms.evict(id);
    const ended = await this.db.select({ token: sessions.token }).from(sessions).where(and(gt(sessions.expiresAt, from), lte(sessions.expiresAt, now)));
    const lapsed = await this.db
      .selectDistinct({ token: sessionAccess.token, docId: sessionAccess.docId })
      .from(sessionAccess)
      .innerJoin(shareLinks, eq(shareLinks.token, sessionAccess.linkToken))
      .where(and(gt(shareLinks.expiresAt, from), lte(shareLinks.expiresAt, now)));
    const gone = new Set(ended.map((s) => s.token));
    let closed = docs.length;
    if (gone.size > 0) closed += this.rooms.kick((peer) => gone.has(peer.sessionToken));
    const holders = new Map<string, string[]>();
    for (const a of lapsed) holders.set(a.docId, [...(holders.get(a.docId) ?? []), a.token]);
    for (const [docId, tokens] of holders) closed += await this.access.enforce([docId], { tokens });
    return closed;
  }

  @Cron(CronExpression.EVERY_HOUR)
  async hourly(): Promise<void> {
    const out = await this.run();
    if (out.documents + out.sessions + out.versions + out.guests > 0) {
      this.logger.log(`Borrados ${out.documents} documentos vencidos, ${out.sessions} sesiones vencidas, ${out.versions} versiones automáticas y ${out.guests} invitados.`);
    }
  }

  async run(now = new Date()): Promise<CleanupResult> {
    await this.enforce(now);
    const docs = await this.db.select({ id: documents.id }).from(documents).where(lt(documents.expiresAt, now));
    const ids = docs.map((d) => d.id);
    if (ids.length > 0) {
      await this.rooms.evictAround(ids, async () => {
        await this.db.delete(documents).where(inArray(documents.id, ids));
      });
    }
    const gone = await this.db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ token: sessions.token });
    await this.db.delete(invites).where(lt(invites.expiresAt, now));
    await this.grants.forget(now);

    const guests = await this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.kind, 'guest'),
          notExists(this.db.select({ one: sql`1` }).from(sessions).where(eq(sessions.userId, users.id))),
          notExists(this.db.select({ one: sql`1` }).from(documents).where(eq(documents.ownerId, users.id))),
        ),
      );
    const guestIds = guests.map(({ id }) => id);
    await deleteAccounts(this.db, guestIds);
    await this.grants.closeAccounts(guestIds);
    await this.packages.forgetOldUses(now);

    const thinned = await this.db
      .delete(versions)
      .where(
        sql`${versions.id} in (
          select id from (
            select id,
              row_number() over (partition by doc_id order by created_at desc, id desc) as newest,
              row_number() over (partition by doc_id, date_trunc('day', created_at at time zone 'UTC') order by created_at desc, id desc) as of_day
            from ${versions} where auto
          ) ranked where newest > ${KEEP_AUTO_VERSIONS} and of_day > 1
        )`,
      )
      .returning({ id: versions.id });

    return { documents: docs.length, sessions: gone.length, versions: thinned.length, guests: guests.length };
  }
}
