import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, gt, inArray, isNull, or, type SQL } from 'drizzle-orm';
import type { RequestHead } from '../http.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { apiTokens, documents, sessionAccess, sessions, shareLinks, teamMembers, users, type DocumentRow, type LinkRole, type Role, type TeamRole } from '../db/schema.js';
import { SessionsService, apiSessionKey, type Session } from '../auth/sessions.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { ROLE_RANK } from '../../../src/sync/protocol.js';

export const atLeast = (role: Role, min: Role): boolean => ROLE_RANK[role] >= ROLE_RANK[min];
/** The highest of `roles`, or undefined when there is none. */
export const highest = <R extends Role>(roles: readonly R[]): R | undefined => roles.reduce<R | undefined>((top, r) => (top === undefined || ROLE_RANK[r] > ROLE_RANK[top] ? r : top), undefined);
/** Whether a peer with `access` must be closed once its session's role is `now` (undefined: no access left). */
export const lost = (access: LinkRole, now: Role | undefined): boolean => now === undefined || !atLeast(now, access);
/** What a peer may change in the live document: the owner edits like an editor. */
export const peerAccess = (role: Role): LinkRole => (role === 'owner' ? 'edit' : role);

function denied(min: Role): string {
  const { noViewAccess, needComment, needEdit, ownerOnly } = cloudTexts().docs;
  return { view: noViewAccess, comment: needComment, edit: needEdit, owner: ownerOnly }[min];
}

export interface Access {
  session: Session;
  doc: DocumentRow;
  role: Role;
}

export const notExpired = (now = new Date()) => or(isNull(documents.expiresAt), gt(documents.expiresAt, now));
export const linkValid = (now = new Date()) => or(isNull(shareLinks.expiresAt), gt(shareLinks.expiresAt, now));

/** Sessions to check again after access changed: every session of these users, or these session keys. */
type Holders = { userIds: readonly string[] } | { tokens: readonly string[] };

/**
 * Who may do what with a document: its owner, the guest a Google session signed in from (edit), the members of its
 * team (edit), links opened in the session while they exist and have not expired, and everyone (edit) in local mode.
 */
@Injectable()
export class AccessService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
  ) {}

  /** Role needed to delete a document or manage its links. */
  get manager(): Role {
    return this.config.mode === 'local' ? 'edit' : 'owner';
  }

  async document(docId: string): Promise<DocumentRow | undefined> {
    const [doc] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), notExpired()))
      .limit(1);
    return doc;
  }

  async roleOf(session: Session, doc: DocumentRow): Promise<Role | undefined> {
    const known = this.roleWithout(session, doc);
    if (known) return known;
    if (doc.teamId !== null && (await this.teamRole(session.user.id, doc.teamId))) return 'edit';
    return this.linkRole(session.token, doc.id);
  }

  /** What `roleOf` says of each session in each document, by `<session> <document>`, with one look at the teams and one at the links. */
  private async rolesOf(live: readonly Session[], docs: readonly DocumentRow[]): Promise<Map<string, Role>> {
    const roles = new Map<string, Role>();
    if (live.length === 0 || docs.length === 0) return roles;
    const isLocal = this.config.mode === 'local';
    const teamIds = [...new Set(docs.flatMap(({ teamId }) => teamId ?? []))];
    const members =
      isLocal || teamIds.length === 0
        ? []
        : await this.db
            .select({ teamId: teamMembers.teamId, userId: teamMembers.userId })
            .from(teamMembers)
            .where(and(inArray(teamMembers.teamId, teamIds), inArray(teamMembers.userId, [...new Set(live.map(({ user }) => user.id))])));
    const linked = isLocal
      ? []
      : await this.db
          .select({ token: sessionAccess.token, docId: sessionAccess.docId, role: sessionAccess.role })
          .from(sessionAccess)
          .innerJoin(shareLinks, eq(shareLinks.token, sessionAccess.linkToken))
          .where(and(inArray(sessionAccess.docId, docs.map(({ id }) => id)), inArray(sessionAccess.token, live.map(({ token }) => token)), linkValid()));
    const inTeam = new Set(members.map(({ teamId, userId }) => `${teamId} ${userId}`));
    const byLink = new Map<string, LinkRole[]>();
    for (const { token, docId, role } of linked) byLink.set(`${token} ${docId}`, [...(byLink.get(`${token} ${docId}`) ?? []), role]);
    for (const session of live) {
      for (const doc of docs) {
        const key = `${session.token} ${doc.id}`;
        const isMember = doc.teamId !== null && inTeam.has(`${doc.teamId} ${session.user.id}`);
        const role = this.roleWithout(session, doc) ?? (isMember ? 'edit' : highest(byLink.get(key) ?? []));
        if (role) roles.set(key, role);
      }
    }
    return roles;
  }

  /** The role that needs no question to the database. */
  private roleWithout(session: Session, doc: DocumentRow): Role | undefined {
    if (doc.ownerId === session.user.id) return 'owner';
    if (this.config.mode === 'local') return 'edit';
    return session.guestUserId !== null && doc.ownerId === session.guestUserId ? 'edit' : undefined;
  }

  /** The user's role in the team, or undefined when it is not a member. */
  async teamRole(userId: string, teamId: string): Promise<TeamRole | undefined> {
    const [row] = await this.db
      .select({ role: teamMembers.role })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
      .limit(1);
    return row?.role;
  }

  /** The user's role in the team: 404 when it is not a member (guests never are), 403 when `min` is admin and it is not. */
  async needTeam(session: Session, teamId: string, min: TeamRole = 'member'): Promise<TeamRole> {
    const role = await this.teamRole(session.user.id, teamId);
    if (!role) throw new NotFoundException(cloudTexts().teams.notFoundOrNotMember);
    if (min === 'admin' && role !== 'admin') throw new ForbiddenException(cloudTexts().teams.adminOnly);
    return role;
  }

  /** Whether the caller may delete the document, share it or move it between spaces: its owner (anyone in local mode) or an admin of its team. */
  async manages(access: Access): Promise<boolean> {
    if (atLeast(access.role, this.manager)) return true;
    return access.doc.teamId !== null && (await this.teamRole(access.session.user.id, access.doc.teamId)) === 'admin';
  }

  /** The caller's access to `docId` when it manages it (see manages); 403 otherwise. */
  async needManager(req: RequestHead, docId: string): Promise<Access> {
    const access = await this.need(req, docId, 'view');
    if (!(await this.manages(access))) throw new ForbiddenException(cloudTexts().docs.managerOnly);
    return access;
  }

  /** The highest role the session holds on the document through links that still exist and have not expired. */
  async linkRole(token: string, docId: string): Promise<LinkRole | undefined> {
    const rows = await this.db
      .select({ role: sessionAccess.role })
      .from(sessionAccess)
      .innerJoin(shareLinks, eq(shareLinks.token, sessionAccess.linkToken))
      .where(and(eq(sessionAccess.token, token), eq(sessionAccess.docId, docId), linkValid()));
    return highest(rows.map((r) => r.role));
  }

  /** The caller's access to `docId`; 401 without session, 404 when it cannot see it, 403 below `min`. */
  async need(req: RequestHead, docId: string, min: Role): Promise<Access> {
    const session = await this.sessions.require(req);
    const doc = await this.document(docId);
    const role = doc ? await this.roleOf(session, doc) : undefined;
    if (!doc || !role) throw new NotFoundException(cloudTexts().docs.notFound);
    if (!atLeast(role, min)) throw new ForbiddenException(denied(min));
    return { session, doc, role };
  }

  /** Gives the session `role` on the document through `linkToken`; returns the highest role it now holds through its links. */
  async grant(token: string, docId: string, role: LinkRole, linkToken: string): Promise<LinkRole> {
    await this.db.insert(sessionAccess).values({ token, docId, role, linkToken }).onConflictDoNothing();
    return (await this.linkRole(token, docId)) ?? role;
  }

  /** After a guest signs in with Google, the new session keeps the links the guest opened (its own documents come through guestUserId). */
  async carryOver(from: Session, toToken: string): Promise<void> {
    const linked = await this.db
      .select({ docId: sessionAccess.docId, role: sessionAccess.role, linkToken: sessionAccess.linkToken })
      .from(sessionAccess)
      .innerJoin(shareLinks, eq(shareLinks.token, sessionAccess.linkToken))
      .where(and(eq(sessionAccess.token, from.token), linkValid()));
    for (const l of linked) await this.grant(toToken, l.docId, l.role, l.linkToken);
  }

  /** Sessions that hold access to the document through the link. */
  async holders(linkToken: string): Promise<string[]> {
    const rows = await this.db.select({ token: sessionAccess.token }).from(sessionAccess).where(eq(sessionAccess.linkToken, linkToken));
    return rows.map((r) => r.token);
  }

  /**
   * After access to `docIds` changed: closes the live connections of `holders` there that lost the access they joined
   * with. A session that is gone loses everything.
   */
  async enforce(docIds: readonly string[], holders: Holders): Promise<number> {
    if (docIds.length === 0) return 0;
    const docs = await this.db.select().from(documents).where(and(inArray(documents.id, [...docIds]), notExpired()));
    const live = await this.sessionsOf(holders);
    const left = await this.rolesOf(live, docs);
    const rooms = new Set(docIds);
    const users = 'userIds' in holders ? new Set(holders.userIds) : undefined;
    const tokens = 'tokens' in holders ? new Set(holders.tokens) : undefined;
    return this.rooms.kick((peer, room) => {
      if (!rooms.has(room) || !(users?.has(peer.userId) ?? tokens?.has(peer.sessionToken))) return false;
      return lost(peer.access, left.get(`${peer.sessionToken} ${room}`));
    });
  }

  /** The sessions (cookies and personal tokens) that `holders` names and that have not ended. */
  private async sessionsOf(holders: Holders): Promise<Session[]> {
    const byUser = 'userIds' in holders;
    const keys = byUser ? holders.userIds : holders.tokens;
    if (keys.length === 0) return [];
    const cookieWhere: SQL | undefined = byUser ? inArray(sessions.userId, [...keys]) : inArray(sessions.token, [...keys]);
    const cookies = await this.db
      .select({ token: sessions.token, user: users, guestUserId: sessions.guestUserId })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(cookieWhere, gt(sessions.expiresAt, new Date())));
    const tokenIds = byUser ? undefined : keys.filter((k) => k.startsWith(apiSessionKey(''))).map((k) => k.slice(apiSessionKey('').length));
    const personal =
      tokenIds?.length === 0
        ? []
        : await this.db
            .select({ id: apiTokens.id, user: users })
            .from(apiTokens)
            .innerJoin(users, eq(users.id, apiTokens.userId))
            .where(tokenIds ? inArray(apiTokens.id, tokenIds) : inArray(apiTokens.userId, [...keys]));
    return [
      ...cookies.map((c): Session => ({ ...c, via: 'cookie' })),
      ...personal.map((t): Session => ({ token: apiSessionKey(t.id), user: t.user, via: 'token', guestUserId: null })),
    ];
  }
}
