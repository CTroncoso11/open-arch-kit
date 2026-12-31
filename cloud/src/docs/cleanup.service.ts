import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, gt, inArray, lt, lte, notExists, sql } from 'drizzle-orm';
import { DAY_MS } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { failureTrace } from '../db/failure.js';
import { documents, invites, sessionAccess, sessions, shareLinks, users, versions } from '../db/schema.js';
import { GrantsService } from '../oauth/grants.service.js';
import { deleteAccounts, signAnonymous } from '../packages/account.js';
import { PackagesService } from '../packages/packages.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { AccessService } from './access.service.js';

interface CleanupResult {
  documents: number;
  sessions: number;
  versions: number;
  guests: number;
}

/** Automatic versions always kept per document. Older ones are thinned to the last of each day, then of each week, then of each month. */
export const KEEP_AUTO_VERSIONS = 48;
export const WEEKLY_AFTER_DAYS = 90;
export const MONTHLY_AFTER_DAYS = 365;
const VERSIONS_AT_ONCE = 500;
const DOCS_AT_ONCE = 200;

/**
 * Every minute: live connections of sessions, links and documents that just expired close. Every hour: expired
 * documents (and all their history), expired sessions, team invites and connected apps, guests left with neither, and old automatic versions go.
 */
@Injectable()
export class CleanupService {
  private readonly logger = new Logger('cleanup');
  /** Expiries up to this moment were already enforced on live connections. */
  private enforcedUntil = new Date();
  /** The passes of `enforce`, one after another: each one starts where the last that ended well stopped. */
  private passes: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(GrantsService) private readonly grants: GrantsService,
    @Inject(PackagesService) private readonly packages: PackagesService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async minutely(): Promise<void> {
    await this.enforce().catch((err: unknown) => this.logger.error(`No se cerraron los accesos vencidos, se reintenta en un minuto: ${failureTrace(err)}`));
  }

  /**
   * Closes what expired since the last pass: rooms of expired documents, connections of expired sessions, and
   * connections above the role a session keeps once one of its links expired.
   */
  enforce(now = new Date()): Promise<number> {
    const pass = this.passes.then(() => this.enforceUntil(now));
    this.passes = pass.catch(() => undefined);
    return pass;
  }

  private async enforceUntil(now: Date): Promise<number> {
    const from = this.enforcedUntil;
    if (now <= from) return 0;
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
    // Only now: what a pass that failed did not close is for the next one.
    this.enforcedUntil = now;
    return closed;
  }

  @Cron(CronExpression.EVERY_HOUR)
  async hourly(): Promise<void> {
    const out = await this.run().catch((err: unknown) => void this.logger.error(`La limpieza no terminó, se reintenta en una hora: ${failureTrace(err)}`));
    if (!out) return;
    if (out.documents + out.sessions + out.versions + out.guests > 0) {
      this.logger.log(`Borrados ${out.documents} documentos vencidos, ${out.sessions} sesiones vencidas, ${out.versions} versiones automáticas y ${out.guests} invitados.`);
    }
  }

  async run(now = new Date()): Promise<CleanupResult> {
    await this.enforce(now);
    const docs = await this.db.select({ id: documents.id }).from(documents).where(lt(documents.expiresAt, now));
    const ids = docs.map((d) => d.id);
    // Some at a time: each one takes its whole history with it, and a statement has a time limit.
    for (let at = 0; at < ids.length; at += DOCS_AT_ONCE) {
      const some = ids.slice(at, at + DOCS_AT_ONCE);
      await this.rooms.evictAround(some, async () => {
        await this.db.delete(documents).where(inArray(documents.id, some));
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
    await signAnonymous(this.db);
    await this.packages.forgetOldUses(now);

    return { documents: docs.length, sessions: gone.length, versions: await this.thinVersions(now), guests: guests.length };
  }

  /**
   * Deletes the automatic versions that are not the last of their day, week or month (UTC, weeks from Monday), by their
   * age. Each age is thinned apart, so what one keeps never depends on a version of another. A week can have the end of
   * a month inside: the last of that month stays too, or a year later there would be nothing of it to keep.
   */
  private async thinVersions(now: Date): Promise<number> {
    const daysAgo = (days: number): string => new Date(now.getTime() - days * DAY_MS).toISOString();
    const lastOf = (period: 'day' | 'week' | 'month') =>
      sql`row_number() over (partition by doc_id, age, date_trunc(${sql.raw(`'${period}'`)}, created_at at time zone 'UTC') order by created_at desc, id desc)`;
    const leaving = await this.db
      .select({ id: versions.id })
      .from(versions)
      .where(
        sql`${versions.id} in (
          select id from (
            select id, age, row_number() over (partition by doc_id order by created_at desc, id desc) as newest,
              ${lastOf('day')} as of_day, ${lastOf('week')} as of_week, ${lastOf('month')} as of_month
            from (
              select id, doc_id, created_at, case
                when created_at < ${daysAgo(MONTHLY_AFTER_DAYS)}::timestamptz then 'monthly'
                when created_at < ${daysAgo(WEEKLY_AFTER_DAYS)}::timestamptz then 'weekly'
                else 'daily' end as age
              from ${versions} where auto
            ) aged
          ) ranked
          where newest > ${KEEP_AUTO_VERSIONS} and case age
            when 'monthly' then of_month > 1
            when 'weekly' then of_week > 1 and of_month > 1
            else of_day > 1 end
        )`,
      );
    // Some at a time, as the documents. A version that is made meanwhile only makes these older.
    for (let at = 0; at < leaving.length; at += VERSIONS_AT_ONCE) {
      const some = leaving.slice(at, at + VERSIONS_AT_ONCE).map(({ id }) => id);
      await this.db.delete(versions).where(and(inArray(versions.id, some), eq(versions.auto, true)));
    }
    return leaving.length;
  }
}
