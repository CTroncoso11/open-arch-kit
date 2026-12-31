import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { DecisionBodySchema, PackageBlock, PackageVersion, ReportBodySchema, ReviewRow } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import type { Session } from '../auth/sessions.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { packageBlocks, packageOwners, packageReports, packages, users } from '../db/schema.js';
import { PackagesService } from './packages.service.js';
import { OFFICIAL, about, accountOf, at, packageFields, packageNotFound, reviewable, summaryOf, type FoundPackage } from './rows.js';

/** Packages in the list of reviews at a time. */
const REVIEWS_MAX = 200;

/** Reports of packages, the answer of their author, and the decisions of who reviews. */
@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(PackagesService) private readonly packages: PackagesService,
  ) {}

  /** One for each account and package, also after a review. Those of accounts that were a day old hide it when they are enough, but never one of Oak. */
  async report(session: Session, owner: string, name: string, { reason, text }: z.infer<typeof ReportBodySchema>, key?: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.select({ name: packages.name }).from(packages).where(at(owner, name)).for('update');
      const { row } = await this.packages.need(session, owner, name, key, tx);
      const added = await tx.insert(packageReports).values({ userId: session.user.id, owner, name, reason, text }).onConflictDoNothing().returning({ name: packageReports.name });
      if (added.length === 0) throw new ConflictException(cloudTexts().packages.alreadyReported);
      // Those of Oak are in the diagrams of everybody: only a reviewer takes one away.
      if (row.hidden || owner === OFFICIAL) return;
      const counted = await tx
        .select({ name: packageReports.name })
        .from(packageReports)
        .innerJoin(users, eq(users.id, packageReports.userId))
        .where(and(about(packageReports, owner, name), eq(packageReports.settled, false), sql`${users.createdAt} <= ${packageReports.createdAt} - interval '1 day'`));
      if (counted.length < this.config.packageReportsToHide) return;
      await tx.update(packages).set({ hidden: true, hiddenReason: null, answer: null }).where(at(owner, name));
    });
  }

  /** Once for each time it is hidden. */
  async answer(session: Session, owner: string, name: string, text: string): Promise<PackageVersion> {
    const mine = and(at(owner, name), eq(packages.ownerUserId, session.user.id), isNull(packages.removedAt));
    const answered = await this.db
      .update(packages)
      .set({ answer: text })
      .where(and(mine, eq(packages.hidden, true), isNull(packages.answer)))
      .returning({ name: packages.name });
    if (answered.length === 0) {
      const [row] = await this.db.select({ hidden: packages.hidden }).from(packages).where(mine).limit(1);
      if (!row) throw packageNotFound();
      throw row.hidden ? new ConflictException(cloudTexts().packages.alreadyAnswered) : new BadRequestException(cloudTexts().packages.notHidden);
    }
    return this.packages.version(session, owner, name);
  }

  private async withReports(found: FoundPackage[], account: string | undefined): Promise<ReviewRow[]> {
    if (found.length === 0) return [];
    const reports = await this.db
      .select()
      .from(packageReports)
      .where(and(eq(packageReports.settled, false), inArray(packageReports.owner, [...new Set(found.map(({ row }) => row.owner))])))
      .orderBy(desc(packageReports.createdAt));
    return found.map((each) => ({
      package: summaryOf(each, account),
      hidden: each.row.hidden,
      answer: each.row.answer,
      reports: reports
        .filter(({ owner, name }) => owner === each.row.owner && name === each.row.name)
        .map(({ reason, text, createdAt }) => ({ reason, text, createdAt: createdAt.toISOString() })),
    }));
  }

  async reviews(session: Session): Promise<ReviewRow[]> {
    const account = accountOf(session);
    const found = await this.db
      .select(packageFields(this.db, account))
      .from(packages)
      .where(reviewable(this.db))
      .orderBy(desc(packages.updatedAt), packages.owner, packages.name)
      .limit(REVIEWS_MAX);
    return this.withReports(found, account);
  }

  async blocks(): Promise<PackageBlock[]> {
    const rows = await this.db.select().from(packageBlocks).orderBy(desc(packageBlocks.createdAt), packageBlocks.owner);
    return rows.map(({ owner, reason, createdAt }) => ({ owner, reason: reason ?? '', createdAt: createdAt.toISOString() }));
  }

  /** The author can publish again. Its packages stay hidden until somebody decides about each one. */
  async unblock(owner: string): Promise<void> {
    const taken = await this.db.delete(packageBlocks).where(eq(packageBlocks.owner, owner)).returning({ owner: packageBlocks.owner });
    if (taken.length === 0) throw new NotFoundException(cloudTexts().packages.notBlocked);
  }

  async decide(session: Session, owner: string, name: string, { decision, reason }: z.infer<typeof DecisionBodySchema>): Promise<ReviewRow> {
    const hide = { hidden: true, hiddenReason: reason, answer: null };
    const found = await this.db.transaction(async (tx) => {
      // The same order as when somebody publishes: first the name of the account, then the package.
      if (decision === 'block') await tx.select({ owner: packageOwners.owner }).from(packageOwners).where(eq(packageOwners.owner, owner)).for('update');
      await tx.select({ name: packages.name }).from(packages).where(at(owner, name)).for('update');
      await this.packages.need(session, owner, name, undefined, tx);
      if (decision === 'leave') {
        await tx.update(packageReports).set({ settled: true }).where(about(packageReports, owner, name));
        await tx.update(packages).set({ hidden: false, hiddenReason: null, answer: null }).where(at(owner, name));
      } else if (decision === 'hide') {
        await tx.update(packages).set(hide).where(at(owner, name));
      } else {
        await tx.insert(packageBlocks).values({ owner, blockedBy: session.user.id, reason }).onConflictDoUpdate({ target: packageBlocks.owner, set: { blockedBy: session.user.id, reason } });
        await tx.update(packages).set(hide).where(or(at(owner, name), and(eq(packages.owner, owner), eq(packages.hidden, false))));
      }
      return this.packages.reviewed(session, owner, name, tx);
    });
    const [row] = await this.withReports([found], accountOf(session));
    if (!row) throw packageNotFound();
    return row;
  }
}
