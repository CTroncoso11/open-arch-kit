import { GoneException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { DAY_MS } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { docSnapshots, docUpdates, documents, shareLinks, type DocumentRow, type LinkRole, type Role } from '../db/schema.js';
import { newId } from '../ids.js';
import type { Session } from '../auth/sessions.service.js';
import { EventsService } from '../events/events.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { AccessService, notExpired } from './access.service.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { viewUrl, type ConnectorLink, type ConnectorSite } from '../../../src/cloud-api.js';

export interface LinkSummary {
  token: string;
  url: string;
  role: LinkRole;
  createdAt: string;
  expiresAt: string | null;
  /** The places the connector link was copied for; null for a normal link. */
  sites: ConnectorSite[] | null;
}

const shareUrl = (origin: string, token: string): string => `${origin}/#/s/${token}`;

const opaqueTag = (tag: string): string => tag.trim().replace(/^W\//, '');

/** Whether an If-None-Match header names `etag` (weak comparison, as GET requires). */
export const matchesEtag = (header: string | undefined, etag: string): boolean => header?.split(',').some((tag) => opaqueTag(tag) === opaqueTag(etag)) ?? false;

/** Number of the last stored change of the document: `updatedAt` stays behind while people edit (see TOUCH_MS of the room). */
const LAST_SEQ = sql<number | null>`greatest(
  (select max(${docUpdates.seq}) from ${docUpdates} where ${docUpdates.docId} = ${documents.id}),
  (select max(${docSnapshots.uptoSeq}) from ${docSnapshots} where ${docSnapshots.docId} = ${documents.id})
)`;

@Injectable()
export class LinksService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
  ) {}

  async create(docId: string, role: LinkRole, expiresInDays: number | undefined, userId: string, origin: string): Promise<{ token: string; url: string }> {
    await this.rooms.forgetDeleted(docId, userId);
    const token = newId(18);
    const expiresAt = expiresInDays === undefined ? null : new Date(Date.now() + expiresInDays * DAY_MS);
    await this.db.insert(shareLinks).values({ token, docId, role, createdBy: userId, expiresAt });
    return { token, url: shareUrl(origin, token) };
  }

  async list(docId: string, origin: string): Promise<LinkSummary[]> {
    const rows = await this.db.select().from(shareLinks).where(eq(shareLinks.docId, docId)).orderBy(desc(shareLinks.createdAt));
    return rows.map((l) => ({
      token: l.token,
      url: l.sites === null ? shareUrl(origin, l.token) : viewUrl(origin, l.token),
      role: l.role,
      createdAt: l.createdAt.toISOString(),
      expiresAt: l.expiresAt?.toISOString() ?? null,
      sites: l.sites,
    }));
  }

  /** The one link of the connectors for a document, made on first use; `site` is added without repeating. */
  async connector(docId: string, site: ConnectorSite, userId: string, origin: string): Promise<ConnectorLink> {
    const { sites } = shareLinks;
    if ((await this.db.$count(shareLinks, and(eq(shareLinks.docId, docId), isNotNull(sites)))) === 0) await this.rooms.forgetDeleted(docId, userId);
    const [row] = await this.db
      .insert(shareLinks)
      .values({ token: newId(18), docId, role: 'view', createdBy: userId, sites: [site] })
      .onConflictDoUpdate({
        target: shareLinks.docId,
        targetWhere: isNotNull(sites),
        set: { sites: sql`case when ${site}::text = any(${sites}) then ${sites} else array_append(${sites}, ${site}::text) end` },
      })
      .returning({ token: shareLinks.token, sites });
    if (!row) throw new NotFoundException(cloudTexts().docs.gone);
    return { token: row.token, url: viewUrl(origin, row.token), sites: row.sites ?? [site] };
  }

  /**
   * The document of a view link and the ETag of its content; 404 for a missing link or another role, 410 when expired.
   * One statement: a title never comes with the ETag of another one.
   */
  async viewSource(token: string): Promise<{ doc: DocumentRow; etag: string }> {
    /** Postgres refuses a text with NUL: anyone could fill the log with errors. */
    if (token.includes('\0')) throw new NotFoundException(cloudTexts().docs.noLink);
    const [found] = await this.db
      .select({ expiresAt: shareLinks.expiresAt, doc: documents, seq: LAST_SEQ })
      .from(shareLinks)
      .leftJoin(documents, and(eq(documents.id, shareLinks.docId), notExpired()))
      .where(and(eq(shareLinks.token, token), eq(shareLinks.role, 'view')))
      .limit(1);
    if (!found) throw new NotFoundException(cloudTexts().docs.noLink);
    if (found.expiresAt && found.expiresAt <= new Date()) throw new GoneException(cloudTexts().docs.linkExpired);
    const { doc, seq } = found;
    if (!doc) throw new NotFoundException(cloudTexts().docs.gone);
    return { doc, etag: `W/"${doc.id}:${doc.updatedAt.getTime()}:${seq ?? 0}"` };
  }

  /** Deletes the link: the sessions that opened it keep only what their other accesses give, and their live connections above that close. */
  async remove(docId: string, token: string): Promise<void> {
    await this.events.aroundDocs([docId], async () => {
      const holders = await this.access.holders(token);
      const deleted = await this.db
        .delete(shareLinks)
        .where(and(eq(shareLinks.docId, docId), eq(shareLinks.token, token)))
        .returning({ token: shareLinks.token });
      if (deleted.length === 0) throw new NotFoundException(cloudTexts().docs.noLink);
      await this.access.enforce([docId], { tokens: holders });
    });
  }

  /** Opens a share link: the caller's session (made on demand) keeps the link's role on the document; answers the role it has now. */
  async open(token: string, sessionFor: () => Promise<Session>): Promise<{ docId: string; role: Role }> {
    const [link] = await this.db.select().from(shareLinks).where(eq(shareLinks.token, token)).limit(1);
    if (!link) throw new NotFoundException(cloudTexts().docs.noLink);
    if (link.expiresAt && link.expiresAt <= new Date()) throw new GoneException(cloudTexts().docs.linkExpired);
    const doc = await this.access.document(link.docId);
    if (!doc) throw new NotFoundException(cloudTexts().docs.gone);
    const session = await sessionFor();
    if (doc.ownerId !== session.user.id) await this.access.grant(session.token, doc.id, link.role, link.token);
    return { docId: doc.id, role: (await this.access.roleOf(session, doc)) ?? link.role };
  }
}
