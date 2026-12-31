import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm';
import { union } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import { slug } from 'oak-format/engine/names.js';
import { UnsupportedConversionError, toOak } from 'oak-format/engine/dsl/index.js';
import { editView, pagesOf } from 'oak-format/engine/model/pages.js';
import type { LinkContent } from '../../../src/cloud-api.js';
import type { DocFormat, JsonObject } from '../../../src/sync/index.js';
import { CONFIG, DAY_MS, GUEST_DAYS, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { documents, sessionAccess, shareLinks, teamMembers, teams, users, type DocumentRow, type LinkRole, type Role } from '../db/schema.js';
import { EventsService } from '../events/events.service.js';
import { newId } from '../ids.js';
import type { Session } from '../auth/sessions.service.js';
import { DocStore } from '../sync/doc-store.js';
import { RoomsService } from '../sync/rooms.service.js';
import { kindOf, newDocState, setMeta } from '../sync/ydoc.js';
import { AccessService, highest, linkValid, notExpired, type Access } from './access.service.js';
import type { CreateDocBody, ExportQuery } from './schemas.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

export interface DocSummary {
  id: string;
  title: string;
  format: DocFormat;
  kind: string;
  updatedAt: string;
  expiresAt: string | null;
  role: Role;
  /** The team space the document lives in. */
  team: TeamRef | null;
}

interface TeamRef {
  id: string;
  name: string;
}

interface ExportFile {
  name: string;
  type: string;
  body: string;
}

/** The .oak text of a diagram; 409 for what has no .oak form. */
function oakOf(content: JsonObject): string {
  try {
    return toOak(content);
  } catch (err) {
    if (!(err instanceof UnsupportedConversionError)) throw err;
    throw new ConflictException(cloudTexts().docs.jsonOnly);
  }
}

/** The diagram without the comments of any page: they name people, and the page to view never draws them. */
const withoutComments = (content: JsonObject): JsonObject => {
  const strip = ({ comments: _comments, ...diagram }: JsonObject): JsonObject => diagram;
  return pagesOf(content).reduce((doc, page) => editView(doc, page.id, strip) ?? doc, strip(content));
};

export const summary = (doc: DocumentRow, role: Role, team: TeamRef | null): DocSummary => ({
  id: doc.id,
  title: doc.title,
  format: doc.format,
  kind: doc.kind,
  updatedAt: doc.updatedAt.toISOString(),
  expiresAt: doc.expiresAt?.toISOString() ?? null,
  role,
  team: doc.teamId === null ? null : team,
});

const teamRef = (team: { id: string | null; name: string | null } | null): TeamRef | null => (team?.id && team.name !== null ? { id: team.id, name: team.name } : null);
const TEAM_REF = { id: teams.id, name: teams.name };

@Injectable()
export class DocsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(DocStore) private readonly store: DocStore,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  /** The documents the session can open, newest first; with `teamId`, only that team's (404 unless the caller is a member). */
  async list(session: Session, teamId?: string): Promise<DocSummary[]> {
    if (teamId !== undefined) await this.access.needTeam(session, teamId);
    const inTeam: SQL | undefined = teamId === undefined ? undefined : eq(documents.teamId, teamId);
    if (this.config.mode === 'local') {
      const rows = await this.db
        .select({ doc: documents, team: TEAM_REF })
        .from(documents)
        .leftJoin(teams, eq(teams.id, documents.teamId))
        .where(and(notExpired(), inTeam))
        .orderBy(desc(documents.updatedAt));
      return rows.map(({ doc, team }) => summary(doc, doc.ownerId === session.user.id ? 'owner' : 'edit', teamRef(team)));
    }
    const { user, guestUserId } = session;
    // Each way in on its own, by its index: an OR over the joins makes the database read all the documents.
    const reachable = union(
      this.db.select({ id: documents.id }).from(documents).where(inArray(documents.ownerId, guestUserId === null ? [user.id] : [user.id, guestUserId])),
      this.db.select({ id: documents.id }).from(teamMembers).innerJoin(documents, eq(documents.teamId, teamMembers.teamId)).where(eq(teamMembers.userId, user.id)),
      this.db.select({ id: sessionAccess.docId }).from(sessionAccess).where(eq(sessionAccess.token, session.token)),
    );
    const rows = await this.db
      .select({ doc: documents, linkRole: sessionAccess.role, member: teamMembers.userId, team: TEAM_REF })
      .from(documents)
      .leftJoin(teams, eq(teams.id, documents.teamId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, documents.teamId), eq(teamMembers.userId, user.id)))
      .leftJoin(sessionAccess, and(eq(sessionAccess.docId, documents.id), eq(sessionAccess.token, session.token)))
      .leftJoin(shareLinks, and(eq(shareLinks.token, sessionAccess.linkToken), linkValid()))
      .where(
        and(
          inArray(documents.id, reachable),
          notExpired(),
          inTeam,
          or(eq(documents.ownerId, user.id), guestUserId === null ? undefined : eq(documents.ownerId, guestUserId), isNotNull(teamMembers.userId), isNotNull(shareLinks.token)),
        ),
      )
      .orderBy(desc(documents.updatedAt));
    const roleOf = (doc: DocumentRow, linkRole: LinkRole | null, member: string | null): Role => {
      if (doc.ownerId === user.id) return 'owner';
      return doc.ownerId === guestUserId || member !== null ? 'edit' : (linkRole ?? 'view');
    };
    const byId = new Map<string, DocSummary>();
    for (const { doc, linkRole, member, team } of rows) {
      const role = roleOf(doc, linkRole, member);
      const seen = byId.get(doc.id);
      if (!seen || highest([seen.role, role]) !== seen.role) byId.set(doc.id, summary(doc, role, teamRef(team)));
    }
    return [...byId.values()];
  }

  /** The list row of one document. */
  async describe(doc: DocumentRow, role: Role): Promise<DocSummary> {
    if (doc.teamId === null) return summary(doc, role, null);
    const [team] = await this.db.select(TEAM_REF).from(teams).where(eq(teams.id, doc.teamId)).limit(1);
    return summary(doc, role, teamRef(team ?? null));
  }

  async create(session: Session, body: z.infer<typeof CreateDocBody>): Promise<string> {
    const isGuest = session.user.kind === 'guest';
    const id = newId();
    const teamId = body.teamId ?? null;
    if (teamId !== null) await this.access.needTeam(session, teamId);
    const expiresAt = isGuest ? new Date(Date.now() + GUEST_DAYS * DAY_MS) : null;
    const state = newDocState(body.content, body.format, body.title);
    await this.events.aroundDocs([id], () =>
      this.db.transaction(async (tx) => {
        if (isGuest) {
          // One at a time for each guest: several at once cannot pass the limit together.
          await tx.select({ id: users.id }).from(users).where(eq(users.id, session.user.id)).for('no key update');
          const max = this.config.limits.guestDocs;
          if ((await tx.$count(documents, eq(documents.ownerId, session.user.id))) >= max) throw new ForbiddenException(cloudTexts().docs.guestLimit(max));
        }
        await tx.insert(documents).values({ id, ownerId: session.user.id, title: body.title, format: body.format, kind: kindOf(body.content), expiresAt, teamId });
        await this.store.initial(id, state, tx);
      }),
    );
    return id;
  }

  async rename(access: Access, title: string): Promise<DocSummary> {
    const doc = await this.events.aroundDocs([access.doc.id], async () => {
      const [row] = await this.db.update(documents).set({ title, updatedAt: new Date() }).where(eq(documents.id, access.doc.id)).returning();
      if (!row) throw new NotFoundException(cloudTexts().docs.gone);
      await this.rooms.mutate(access.doc.id, access.session.user.id, (ydoc) => setMeta(ydoc, { title }));
      return row;
    });
    return this.describe(doc, access.role);
  }

  async remove(docId: string): Promise<void> {
    await this.events.aroundDocs([docId], () =>
      this.rooms.evictAround([docId], async () => {
        await this.db.delete(documents).where(eq(documents.id, docId));
      }),
    );
  }

  /** A document the session's guest made becomes the signed-in Google user's and stops expiring. */
  async claim(access: Access): Promise<DocSummary> {
    const { session, doc } = access;
    if (session.user.kind !== 'google') throw new ForbiddenException(cloudTexts().docs.claimNeedsGoogle);
    if (doc.ownerId === session.user.id) throw new ConflictException(cloudTexts().docs.alreadyYours);
    if (session.guestUserId === null || doc.ownerId !== session.guestUserId) throw new ForbiddenException(cloudTexts().docs.claimGuestOnly);
    const [claimed] = await this.events.aroundDocs([doc.id], () => this.db.update(documents).set({ ownerId: session.user.id, expiresAt: null }).where(eq(documents.id, doc.id)).returning());
    return this.describe(claimed ?? doc, 'owner');
  }

  /** What the page that shows a diagram draws; 409 for what has no .oak form. */
  async linkContent(doc: DocumentRow): Promise<LinkContent> {
    const { content } = await this.rooms.read(doc.id);
    return { title: doc.title, text: oakOf(withoutComments(content)) };
  }

  /** The file to download. The images of a diagram are drawn in the browser. */
  async export(doc: DocumentRow, format: z.infer<typeof ExportQuery>['format']): Promise<ExportFile> {
    const { content } = await this.rooms.read(doc.id);
    const name = slug(doc.title);
    switch (format) {
      case 'json':
        return { name: `${name}.json`, type: 'application/json', body: JSON.stringify(content, null, 2) + '\n' };
      case 'oak': {
        const text = oakOf(content);
        return { name: `${name}.oak`, type: 'text/plain', body: text.endsWith('\n') ? text : `${text}\n` };
      }
    }
  }
}
