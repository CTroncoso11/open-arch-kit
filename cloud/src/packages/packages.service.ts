import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { PackageLevel, PackageLikesSchema, PackageList, PackageOrder, PackagePage, PackageQuerySchema, PackageVersion, PackageVersionRow, PublishPackageSchema } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { communityTexts } from '../../../src/i18n/community.js';
import type { Session } from '../auth/sessions.service.js';
import { CONFIG, DAY_MS, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { packageBlocks, packageFavourites, packageLikes, packageOwners, packageReports, packageUses, packageVersions, packages, type PackageRow } from '../db/schema.js';
import { newToken } from '../ids.js';
import { AccessService } from '../docs/access.service.js';
import { sameSecret } from '../provider-login.js';
import { loadOfficial } from './official.js';
import { openPack } from './pack-text.js';
import { isReservedName, isReservedOwner } from './reserved.js';
import { shownText } from './account.js';
import { about, accountOf, at, favouriteOf, nextKey, ofTeamsOf, opensWithKey, packageFields, packageNotFound, reviewable, saveVersion, summaryOf, unavailableOf, visibleTo, type FoundPackage } from './rows.js';
import { decodeCursor, encodeCursor, normalizeSearch, type PackageCursor } from './search.js';

const PACKAGES_PER_DAY = 20;
const PACKAGES_PER_DAY_NEW_ACCOUNT = 3;
const NEW_ACCOUNT_DAYS = 7;
const PACKAGE_VERSIONS_MAX = 100;
const PACKAGE_PAGE_SIZE = 24;

const KB = 1024;
const MB = 1024 * KB;

const NO_DERIVATIVES = 'all-rights-reserved';

export type PackageLikes = z.infer<typeof PackageLikesSchema>;

/**
 * What a list is ordered by, as a number: a date goes in whole milliseconds, the ones that a cursor carries. The
 * indexes `packages_by_*` have these same expressions, with `::float8`.
 */
const ORDERED_BY: Record<PackageOrder, SQL> = {
  likes: sql`${packages.likes}`,
  uses: sql`${packages.uses}`,
  newest: sql`floor(extract(epoch from ${packages.updatedAt} at time zone 'UTC') * 1000)`,
};

/** The first condition is in the others too: it is the one that lets the database start at the place of the cursor. */
const after = (rank: SQL<number>, cursor: PackageCursor): SQL =>
  sql`(${rank} <= ${cursor.rank}::float8 and (${rank} < ${cursor.rank}::float8 or (${packages.owner}, ${packages.name}) > (${cursor.owner}, ${cursor.name})))`;

/** Whether the caller came with the key that the package has now. */
const opens = (key: string | undefined, { linkKey }: PackageRow): boolean => linkKey !== null && sameSecret(linkKey, key);

const utcDay = (date = new Date()): string => date.toISOString().slice(0, 10);

/** Packages of the community: their versions, who sees them, the search, likes, favourites and uses. */
@Injectable()
export class PackagesService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(AccessService) private readonly access: AccessService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.giveMissingKeys();
    if (this.config.packagesDir !== null) await loadOfficial(this.db, this.config.packagesDir);
  }

  isReviewer(session: Session | undefined): boolean {
    return session !== undefined && this.config.reviewers.has(session.user.id);
  }

  /** The packages of the level `link` from before it had a key, or that a server of before left in it while this one started. */
  private async giveMissingKeys(): Promise<void> {
    const keyless = and(eq(packages.level, 'link'), isNull(packages.linkKey), isNull(packages.removedAt));
    for (const { owner, name } of await this.db.select({ owner: packages.owner, name: packages.name }).from(packages).where(keyless)) {
      await this.db.update(packages).set({ linkKey: newToken() }).where(and(at(owner, name), keyless));
    }
  }

  /** The package when the account sees it, when `key` is the one of its link, or when `also` is true of it. */
  private async find(account: string | undefined, owner: string, name: string, { key, also, db = this.db }: { key?: string | undefined; also?: SQL | undefined; db?: Db }): Promise<FoundPackage | undefined> {
    const isSeen = sql<boolean>`${or(visibleTo(this.db, account), also)}`;
    const [found] = await db
      .select({ ...packageFields(this.db, account), isSeen })
      .from(packages)
      .where(and(at(owner, name), or(isSeen, key === undefined ? undefined : opensWithKey)))
      .limit(1);
    return found && (found.isSeen || opens(key, found.row)) ? found : undefined;
  }

  /** The package when the caller may see it; a reviewer also sees the ones to review. 404 otherwise, as when it does not exist. */
  async need(session: Session | undefined, owner: string, name: string, key?: string, db = this.db): Promise<FoundPackage> {
    const found = await this.find(accountOf(session), owner, name, { key, db, also: this.isReviewer(session) ? reviewable(this.db) : undefined });
    if (!found) throw packageNotFound();
    return found;
  }

  /** The package that a reviewer just decided about: the decision itself can put it out of their sight. */
  async reviewed(session: Session, owner: string, name: string, db: Db): Promise<FoundPackage> {
    const found = await this.find(accountOf(session), owner, name, { db, also: sql`true` });
    if (!found) throw packageNotFound();
    return found;
  }

  /* ---------- owner ---------- */

  async owner(session: Session, db = this.db): Promise<{ owner: string | null }> {
    const [row] = await db.select({ owner: packageOwners.owner }).from(packageOwners).where(eq(packageOwners.userId, session.user.id)).limit(1);
    return { owner: row?.owner ?? null };
  }

  /** The name of an account that is gone stays taken: files point to its packages. */
  async chooseOwner(session: Session, owner: string): Promise<{ owner: string }> {
    const texts = cloudTexts().packages;
    if (isReservedOwner(owner)) throw new BadRequestException(texts.reserved(owner));
    const [chosen] = await this.db.insert(packageOwners).values({ userId: session.user.id, owner }).onConflictDoNothing().returning({ owner: packageOwners.owner });
    if (chosen) return chosen;
    throw new ConflictException((await this.owner(session)).owner === null ? texts.ownerTaken : texts.ownerFixed);
  }

  /* ---------- reading and search ---------- */

  /** The version, or the newest one. */
  async version(session: Session | undefined, owner: string, name: string, { version, key }: { version?: number; key?: string | undefined } = {}): Promise<PackageVersion> {
    const found = await this.need(session, owner, name, key);
    const { row } = found;
    const [kept] = await this.db
      .select()
      .from(packageVersions)
      .where(and(about(packageVersions, owner, name), eq(packageVersions.version, version ?? row.latestVersion)))
      .limit(1);
    if (!kept) throw new NotFoundException(cloudTexts().packages.versionNotFound);
    const summary = summaryOf(found, accountOf(session));
    return {
      package: summary,
      version: kept.version,
      latest: row.latestVersion,
      text: shownText(kept, row),
      notes: kept.notes,
      createdAt: kept.createdAt.toISOString(),
      basedOn: kept.basedOn,
      hidden: summary.mine && row.hidden ? { reason: await this.hiddenReason(found), answer: row.answer } : null,
    };
  }

  /** What the reviewer wrote, or the kinds of the reports: never the words of who reported. */
  private async hiddenReason({ row }: FoundPackage): Promise<string> {
    const texts = cloudTexts().packages;
    if (row.hiddenReason !== null) return row.hiddenReason || texts.hiddenByReview;
    const reasons = await this.db
      .selectDistinct({ reason: packageReports.reason })
      .from(packageReports)
      .where(and(about(packageReports, row.owner, row.name), eq(packageReports.settled, false)))
      .orderBy(asc(packageReports.reason));
    return texts.hiddenByReports(reasons.map(({ reason }) => communityTexts().report.reasons[reason]));
  }

  async versions(session: Session | undefined, owner: string, name: string, key?: string): Promise<PackageVersionRow[]> {
    await this.need(session, owner, name, key);
    const rows = await this.db
      .select({ version: packageVersions.version, notes: packageVersions.notes, createdAt: packageVersions.createdAt })
      .from(packageVersions)
      .where(about(packageVersions, owner, name))
      .orderBy(desc(packageVersions.version));
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  private listed(list: PackageList, account: string | undefined): SQL | undefined {
    if (list === 'community') return and(eq(packages.level, 'public'), eq(packages.hidden, false), isNull(packages.removedAt));
    if (account === undefined) return undefined;
    if (list === 'mine') return eq(packages.ownerUserId, account);
    return list === 'team' ? ofTeamsOf(this.db, account) : favouriteOf(this.db, account);
  }

  async list(session: Session | undefined, query: z.infer<typeof PackageQuerySchema>): Promise<PackagePage> {
    const { list, order } = query;
    const account = accountOf(session);
    const listed = this.listed(list, account);
    if (!listed) return { items: [], cursor: null };
    const cursor = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && cursor?.order !== order) throw new BadRequestException(cloudTexts().packages.badCursor);

    /** What the community lists, everybody sees. Without the question, the database reads the page from an index. */
    const visible = list === 'community' ? sql<boolean>`true` : visibleTo(this.db, account);
    /** Neither the order, the search nor the cursor tells more than the name of a favourite that is not available. */
    const rank = list === 'community' ? sql<number>`(${ORDERED_BY[order]})::float8` : sql<number>`(case when ${visible} then ${ORDERED_BY[order]} else 0 end)::float8`;
    const text = normalizeSearch(query.q?.trim() ?? '');
    const rows = await this.db
      .select({ ...packageFields(this.db, account), visible, rank })
      .from(packages)
      .where(
        and(
          listed,
          list === 'favourites' ? undefined : visible,
          list === 'team' ? eq(packages.hidden, false) : undefined,
          text ? or(and(visible, sql`strpos(${packages.search}, ${text}) > 0`), sql`strpos(${packages.owner} || '/' || ${packages.name}, ${text}) > 0`) : undefined,
          query.kind ? and(visible, sql`${query.kind} = any(${packages.kinds})`) : undefined,
          cursor && after(rank, cursor),
        ),
      )
      .orderBy(desc(rank), asc(packages.owner), asc(packages.name))
      .limit(PACKAGE_PAGE_SIZE + 1);
    const page = rows.slice(0, PACKAGE_PAGE_SIZE);
    const last = page.at(-1);
    return {
      items: page.map((found) => (found.visible ? summaryOf(found, account) : unavailableOf(found.row))),
      cursor: last && rows.length > page.length ? encodeCursor({ order, rank: last.rank, owner: last.row.owner, name: last.row.name }) : null,
    };
  }

  /* ---------- publishing ---------- */

  private async teamFor(session: Session, level: PackageLevel, teamId: string | undefined): Promise<string | null> {
    if (level !== 'team') return null;
    if (!teamId) throw new BadRequestException(cloudTexts().packages.teamRequired);
    await this.access.needTeam(session, teamId);
    return teamId;
  }

  /**
   * The credit of the package that `pack` was made from. Refused when nobody may change that one, and when the caller
   * cannot see it: the answer does not say whether it exists. A credit that `pack` already has stays when its base goes.
   */
  private async basedOn(session: Session, { basedOn: source, basedOnKey: key }: z.infer<typeof PublishPackageSchema>, pack: { owner: string; name: string }): Promise<string | undefined> {
    if (!source) return undefined;
    const [owner = '', name = ''] = source.split('/');
    const base = await this.find(session.user.id, owner, name, { key });
    if (!base) {
      const credited = await this.db.$count(packageVersions, and(about(packageVersions, pack.owner, pack.name), eq(packageVersions.basedOn, source)));
      if (credited === 0) throw new NotFoundException(cloudTexts().packages.noBase(source));
      return source;
    }
    if (base.row.license === NO_DERIVATIVES && base.row.ownerUserId !== session.user.id) throw new BadRequestException(cloudTexts().packages.noDerivatives(source));
    return source;
  }

  private async refuseBlocked(owner: string, db = this.db): Promise<void> {
    if ((await db.$count(packageBlocks, eq(packageBlocks.owner, owner))) > 0) throw new ForbiddenException(cloudTexts().packages.blocked);
  }

  private async withinDailyLimit(session: Session, db: Db): Promise<void> {
    const isNew = Date.now() - session.user.createdAt.getTime() < NEW_ACCOUNT_DAYS * DAY_MS;
    const max = isNew ? PACKAGES_PER_DAY_NEW_ACCOUNT : PACKAGES_PER_DAY;
    const today = await db.$count(packages, and(eq(packages.ownerUserId, session.user.id), gte(packages.createdAt, new Date(Date.now() - DAY_MS))));
    if (today >= max) throw new ForbiddenException(cloudTexts().packages.dailyLimit(max));
  }

  /**
   * What the account keeps counts, hidden or not; a package that its author deleted has no texts left. Only right while
   * the caller holds the row of `owner`: another version cannot come in between.
   */
  private async withinStorage(owner: string, size: number, db: Db): Promise<void> {
    const max = this.config.limits.packageBytes;
    const [kept] = await db
      .select({ bytes: sql`coalesce(sum(coalesce(${packageVersions.bytes}, octet_length(${packageVersions.text}))), 0)`.mapWith(Number) })
      .from(packageVersions)
      .where(eq(packageVersions.owner, owner));
    const used = kept?.bytes ?? 0;
    if (used + size > max) throw new ForbiddenException(cloudTexts().packages.storageLimit(max / MB, Math.floor((used * 10) / MB) / 10, Math.ceil(size / KB)));
  }

  async publish(session: Session, body: z.infer<typeof PublishPackageSchema>): Promise<PackageVersion> {
    const texts = cloudTexts().packages;
    const { owner } = await this.owner(session);
    if (owner === null) throw new BadRequestException(texts.noOwner);
    await this.refuseBlocked(owner);
    /** The name of a Google account can be its email: it is not signed with it. */
    const pack = openPack(body.text, (author) => (author === '' || author.toLowerCase() === session.user.email?.toLowerCase() ? owner : author));
    const { name, version } = pack;
    if (pack.owner !== owner) throw new BadRequestException(texts.otherOwner(owner));
    if (isReservedName(name)) throw new BadRequestException(texts.reserved(name));
    const teamId = await this.teamFor(session, body.level, body.teamId);
    const basedOn = await this.basedOn(session, body, { owner, name });

    await this.db.transaction(async (tx) => {
      // One at a time for each account: two versions at once, the limit of a day and a block cannot cross.
      await tx.select({ owner: packageOwners.owner }).from(packageOwners).where(eq(packageOwners.owner, owner)).for('update');
      await this.refuseBlocked(owner, tx);
      const [kept] = await tx.select({ latestVersion: packages.latestVersion, removedAt: packages.removedAt }).from(packages).where(at(owner, name)).limit(1);
      if (kept?.removedAt) throw new ConflictException(texts.nameUsed);
      const next = (kept?.latestVersion ?? 0) + 1;
      if (next > PACKAGE_VERSIONS_MAX) throw new ConflictException(texts.versionsLimit(PACKAGE_VERSIONS_MAX));
      if (version !== next) throw new ConflictException(texts.nextVersion(next));
      if (!kept) await this.withinDailyLimit(session, tx);
      await this.withinStorage(owner, Buffer.byteLength(pack.text), tx);
      const [before] = await tx
        .select({ basedOn: packageVersions.basedOn })
        .from(packageVersions)
        .where(and(about(packageVersions, owner, name), eq(packageVersions.version, next - 1)))
        .limit(1);
      await saveVersion(tx, { pack, ownerUserId: session.user.id, description: body.description, notes: body.notes, basedOn: basedOn ?? before?.basedOn ?? null, level: body.level, teamId });
    });
    return this.version(session, owner, name, { version });
  }

  private readonly ownedBy = (session: Session, owner: string, name: string): SQL | undefined => and(at(owner, name), eq(packages.ownerUserId, session.user.id), isNull(packages.removedAt));

  async setLevel(session: Session, owner: string, name: string, level: PackageLevel, team: string | undefined): Promise<PackageVersion> {
    const teamId = await this.teamFor(session, level, team);
    const changed = await this.db.update(packages).set({ level, teamId, linkKey: nextKey(level) }).where(this.ownedBy(session, owner, name)).returning({ name: packages.name });
    if (changed.length === 0) throw packageNotFound();
    return this.version(session, owner, name);
  }

  /** The link of before stops opening the package, also for who kept it as a favourite with it. */
  async renewKey(session: Session, owner: string, name: string): Promise<PackageVersion> {
    const mine = this.ownedBy(session, owner, name);
    const changed = await this.db.update(packages).set({ linkKey: newToken() }).where(and(mine, eq(packages.level, 'link'))).returning({ name: packages.name });
    if (changed.length === 0) throw (await this.db.$count(packages, mine)) > 0 ? new BadRequestException(cloudTexts().packages.noKey) : packageNotFound();
    return this.version(session, owner, name);
  }

  /** Takes the package away with the text of all its versions. The name stays: nobody can put another thing there. */
  async remove(session: Session, owner: string, name: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const removed = await tx
        .update(packages)
        .set({ removedAt: new Date(), title: '', description: '', author: '', search: '', linkKey: null })
        .where(this.ownedBy(session, owner, name))
        .returning({ name: packages.name });
      if (removed.length === 0) throw packageNotFound();
      await tx.delete(packageVersions).where(about(packageVersions, owner, name));
    });
  }

  /* ---------- likes, favourites and uses ---------- */

  private async count(tx: Db, owner: string, name: string, change: { likes: SQL } | { uses: SQL }): Promise<{ likes: number; uses: number }> {
    const [counts] = await tx.update(packages).set(change).where(at(owner, name)).returning({ likes: packages.likes, uses: packages.uses });
    if (!counts) throw packageNotFound();
    return counts;
  }

  async like(session: Session, owner: string, name: string, key?: string): Promise<PackageLikes> {
    return this.db.transaction(async (tx) => {
      const { row } = await this.need(session, owner, name, key, tx);
      const added = await tx.insert(packageLikes).values({ userId: session.user.id, owner, name }).onConflictDoNothing().returning({ name: packageLikes.name });
      const { likes } = added.length > 0 ? await this.count(tx, owner, name, { likes: sql`${packages.likes} + 1` }) : row;
      return { likes, liked: true };
    });
  }

  /** Also of a package that is no longer seen: the like is of who gave it. */
  async unlike(session: Session, owner: string, name: string, key?: string): Promise<PackageLikes> {
    return this.db.transaction(async (tx) => {
      const taken = await tx
        .delete(packageLikes)
        .where(and(about(packageLikes, owner, name), eq(packageLikes.userId, session.user.id)))
        .returning({ name: packageLikes.name });
      const { likes } = taken.length > 0 ? await this.count(tx, owner, name, { likes: sql`${packages.likes} - 1` }) : (await this.need(session, owner, name, key, tx)).row;
      return { likes, liked: false };
    });
  }

  /** With the key of a link, the favourite keeps it: the account opens the package without the link while the key is good. */
  async favourite(session: Session, owner: string, name: string, key?: string): Promise<{ favourite: boolean }> {
    const { row } = await this.need(session, owner, name, key);
    const linkKey = opens(key, row) ? row.linkKey : null;
    const adding = this.db.insert(packageFavourites).values({ userId: session.user.id, owner, name, linkKey });
    if (linkKey === null) await adding.onConflictDoNothing();
    else await adding.onConflictDoUpdate({ target: [packageFavourites.userId, packageFavourites.owner, packageFavourites.name], set: { linkKey } });
    return { favourite: true };
  }

  async unfavourite(session: Session, owner: string, name: string, key?: string): Promise<{ favourite: boolean }> {
    const taken = await this.db
      .delete(packageFavourites)
      .where(and(about(packageFavourites, owner, name), eq(packageFavourites.userId, session.user.id)))
      .returning({ name: packageFavourites.name });
    if (taken.length === 0) await this.need(session, owner, name, key);
    return { favourite: false };
  }

  /** One for each account, package and day; without an account it is not counted. */
  async use(session: Session | undefined, owner: string, name: string, key?: string): Promise<{ uses: number }> {
    const { row } = await this.need(session, owner, name, key);
    const userId = accountOf(session);
    if (userId === undefined) return { uses: row.uses };
    return this.db.transaction(async (tx) => {
      const added = await tx.insert(packageUses).values({ userId, owner, name, day: utcDay() }).onConflictDoNothing().returning({ name: packageUses.name });
      const { uses } = added.length > 0 ? await this.count(tx, owner, name, { uses: sql`${packages.uses} + 1` }) : row;
      return { uses };
    });
  }

  /** The uses of the days before are already in the count. */
  async forgetOldUses(now: Date): Promise<void> {
    await this.db.delete(packageUses).where(lt(packageUses.day, utcDay(now)));
  }
}
