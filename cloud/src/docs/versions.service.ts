import { isDeepStrictEqual } from 'node:util';
import { ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { ReplacedVersion, SavedVersion } from '../../../src/cloud-api.js';
import type { JsonObject } from '../../../src/sync/index.js';
import type { Session } from '../auth/sessions.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { documents, users, versions } from '../db/schema.js';
import { HttpErrorWith } from '../http.js';
import { newId } from '../ids.js';
import { RateLimiter } from '../rate-limit.js';
import { RoomsService, type DocState } from '../sync/rooms.service.js';
import { contentOf } from '../sync/ydoc.js';
import { AccessService, atLeast, type Access } from './access.service.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

export interface VersionSummary {
  id: string;
  name: string;
  auto: boolean;
  createdAt: string;
  author: string | null;
  /** Whether the caller may delete it. */
  removable: boolean;
}

export interface VersionPage {
  limit: number;
  /** Id of the last version of the previous page: the list goes on with older ones. */
  before?: string | undefined;
}

const MB = 1024 * 1024;
/** What other people save in the documents of an owner takes at most this part of the space, so the owner always has the rest. */
const OTHERS_PART = 1 / 4;

const isSelf = ({ user, guestUserId }: Session, userId: string | null): boolean => userId !== null && (userId === user.id || userId === guestUserId);

/** A version gives back only the content, so two states with the same content are the same version. */
const holdsTheSame = (state: Uint8Array, now: DocState): boolean => Buffer.from(state).equals(now.state) || isDeepStrictEqual(contentOf(state), now.content);

/** The oldest `count` versions that the caller may delete, of a list that starts with the oldest; undefined when there are not so many. */
function leavingOf<V extends { userId: string | null }>(saved: readonly V[], count: number, mayRemove: (userId: string | null) => boolean): V[] | undefined {
  if (count <= 0) return [];
  const leaving = saved.filter(({ userId }) => mayRemove(userId)).slice(0, count);
  return leaving.length === count ? leaving : undefined;
}

@Injectable()
export class VersionsService {
  private readonly saves: RateLimiter;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(AccessService) private readonly access: AccessService,
  ) {
    this.saves = new RateLimiter(config.limits.versionsPerMinute);
  }

  /** Newest first, `page.limit` at a time. */
  async list(access: Access, page: VersionPage): Promise<VersionSummary[]> {
    const docId = access.doc.id;
    const after = page.before
      ? sql`(${versions.createdAt}, ${versions.id}) < (select v.created_at, v.id from ${versions} v where v.id = ${page.before} and v.doc_id = ${docId})`
      : undefined;
    const rows = await this.db
      .select({ id: versions.id, name: versions.name, auto: versions.auto, createdAt: versions.createdAt, author: users.name, userId: versions.userId })
      .from(versions)
      .leftJoin(users, eq(users.id, versions.userId))
      .where(and(eq(versions.docId, docId), after))
      .orderBy(desc(versions.createdAt), desc(versions.id))
      .limit(page.limit);
    const mayRemove = await this.remover(access);
    return rows.map(({ userId, createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString(), removable: mayRemove(userId) }));
  }

  /**
   * Saves what the document holds now, unless the last version a person saved holds the same. In a full document the oldest
   * ones that the caller may delete give their place, but only when `replace` names them: until then it answers which ones they are.
   * The space counts for the owner of the document, and the others have a part of it.
   */
  async create(access: Access, name: string, replace: readonly string[] = []): Promise<SavedVersion> {
    const { session, doc } = access;
    if (!this.saves.take(session.user.id)) throw new HttpException(cloudTexts().http.tooManyRequests, HttpStatus.TOO_MANY_REQUESTS);
    const now = await this.rooms.read(doc.id);
    const mayRemove = await this.remover(access);
    return this.db.transaction(async (tx) => {
      /** Saves at the same time in one account go one after another, so together they stay under the limits. */
      const [owner] = await tx
        .select({ id: users.id, kind: users.kind })
        .from(users)
        .innerJoin(documents, eq(documents.ownerId, users.id))
        .where(eq(documents.id, doc.id))
        .for('no key update', { of: users });
      if (!owner) throw new NotFoundException(cloudTexts().docs.gone);

      const [last] = await tx
        .select({ id: versions.id, name: versions.name, state: versions.state })
        .from(versions)
        .where(and(eq(versions.docId, doc.id), eq(versions.auto, false)))
        .orderBy(desc(versions.createdAt), desc(versions.id))
        .limit(1);
      if (last && holdsTheSame(last.state, now)) return { id: last.id, same: last.name };

      const { versionsPerDoc, versionBytes, guestVersionBytes } = this.config.limits;
      const saved = await tx
        .select({ id: versions.id, name: versions.name, createdAt: versions.createdAt, userId: versions.userId })
        .from(versions)
        .where(and(eq(versions.docId, doc.id), eq(versions.auto, false)))
        .orderBy(versions.createdAt, versions.id);
      const leaving = leavingOf(saved, saved.length + 1 - versionsPerDoc, mayRemove);
      if (!leaving) throw new ForbiddenException(cloudTexts().docs.versionsFullOwner(versionsPerDoc));
      const leavingIds = leaving.map(({ id }) => id);
      if (leaving.length > 0 && !isDeepStrictEqual(new Set(replace), new Set(leavingIds))) {
        const replaces = leaving.map(({ id, name, createdAt }): ReplacedVersion => ({ id, name, createdAt: createdAt.toISOString() }));
        throw new HttpErrorWith(HttpStatus.CONFLICT, cloudTexts().docs.versionsFull(versionsPerDoc), { replaces });
      }
      // Before the space is counted: what they took is free for the new one. A refusal below brings them back.
      if (leaving.length > 0) await tx.delete(versions).where(inArray(versions.id, leavingIds));

      const [used] = await tx
        .select({
          bytes: sql`coalesce(sum(octet_length(${versions.state})), 0)`.mapWith(Number),
          others: sql`coalesce(sum(octet_length(${versions.state})) filter (where ${versions.userId} <> ${owner.id}), 0)`.mapWith(Number),
        })
        .from(versions)
        .innerJoin(documents, eq(documents.id, versions.docId))
        .where(and(eq(documents.ownerId, owner.id), eq(versions.auto, false)));
      const maxBytes = owner.kind === 'guest' ? guestVersionBytes : versionBytes;
      const texts = cloudTexts().docs;
      const isOwner = isSelf(session, owner.id);
      const inMb = (bytes: number): number => Math.round(bytes / MB);
      if ((used?.bytes ?? 0) + now.state.length > maxBytes) throw new ForbiddenException(isOwner ? texts.versionSpaceFull(inMb(maxBytes)) : texts.versionSpaceFullOwner(inMb(maxBytes)));
      if (!isOwner && (used?.others ?? 0) + now.state.length > maxBytes * OTHERS_PART) throw new ForbiddenException(texts.versionSpaceFullOthers(inMb(maxBytes * OTHERS_PART)));

      const id = newId();
      await tx.insert(versions).values({ id, docId: doc.id, name, auto: false, state: now.state, userId: session.user.id });
      return { id };
    });
  }

  async remove(access: Access, versionId: string): Promise<void> {
    const which = and(eq(versions.docId, access.doc.id), eq(versions.id, versionId));
    const [row] = await this.db.select({ userId: versions.userId }).from(versions).where(which).limit(1);
    if (!row) throw new NotFoundException(cloudTexts().docs.noVersion);
    if (!(await this.remover(access))(row.userId)) throw new ForbiddenException(cloudTexts().docs.versionNotYours);
    await this.db.delete(versions).where(which);
  }

  async content(docId: string, versionId: string): Promise<JsonObject> {
    const [row] = await this.db
      .select({ state: versions.state })
      .from(versions)
      .where(and(eq(versions.docId, docId), eq(versions.id, versionId)))
      .limit(1);
    if (!row) throw new NotFoundException(cloudTexts().docs.noVersion);
    return contentOf(row.state);
  }

  /** Which versions the caller may delete, by who saved them: all for who manages the document, their own for an editor. */
  private async remover(access: Access): Promise<(userId: string | null) => boolean> {
    if (await this.access.manages(access)) return () => true;
    const canEdit = atLeast(access.role, 'edit');
    return (userId) => canEdit && isSelf(access.session, userId);
  }
}
