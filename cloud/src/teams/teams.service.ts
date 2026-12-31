import { ConflictException, ForbiddenException, GoneException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { DAY_MS } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { documents, invites, teamMembers, teams, users, type TeamRole, type UserKind } from '../db/schema.js';
import { EventsService } from '../events/events.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { newId } from '../ids.js';
import { hashToken } from '../auth/tokens.service.js';
import type { Session } from '../auth/sessions.service.js';
import { AccessService, type Access } from '../docs/access.service.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

export interface TeamSummary {
  id: string;
  name: string;
  /** The caller's role. */
  role: TeamRole;
  members: number;
  createdAt: string;
}

export interface MemberSummary {
  id: string;
  name: string;
  kind: UserKind;
  avatar: string | null;
  role: TeamRole;
  joinedAt: string;
}

export interface InviteSummary {
  id: string;
  role: TeamRole;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedInvite extends InviteSummary {
  token: string;
  url: string;
}

const inviteUrl = (origin: string, token: string): string => `${origin}/#/t/${token}`;

/** Spaces where every member edits the team's documents; admins manage members, invites and the team's documents. */
@Injectable()
export class TeamsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
  ) {}

  /** Guests have no teams: their documents expire and they have no account to keep a membership. */
  canJoin(session: Session): void {
    if (session.user.kind === 'guest') throw new ForbiddenException(cloudTexts().teams.needsGoogle);
  }

  async create(session: Session, name: string): Promise<TeamSummary> {
    this.canJoin(session);
    const id = newId();
    await this.events.aroundTeam(id, () =>
      this.db.transaction(async (tx) => {
        await tx.insert(teams).values({ id, name, createdBy: session.user.id });
        await tx.insert(teamMembers).values({ teamId: id, userId: session.user.id, role: 'admin' });
      }),
    );
    return this.summary(id, session.user.id);
  }

  async list(userId: string): Promise<TeamSummary[]> {
    const mine = this.db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId));
    const counts = this.db.select({ teamId: teamMembers.teamId, members: count().as('members') }).from(teamMembers).where(inArray(teamMembers.teamId, mine)).groupBy(teamMembers.teamId).as('counts');
    const rows = await this.db
      .select({ team: teams, role: teamMembers.role, members: counts.members })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .innerJoin(counts, eq(counts.teamId, teams.id))
      .where(eq(teamMembers.userId, userId))
      .orderBy(asc(teams.name), asc(teams.id));
    return rows.map(({ team, role, members }) => ({ id: team.id, name: team.name, role, members: Number(members), createdAt: team.createdAt.toISOString() }));
  }

  async summary(teamId: string, userId: string): Promise<TeamSummary> {
    const found = (await this.list(userId)).find((t) => t.id === teamId);
    if (!found) throw new NotFoundException(cloudTexts().teams.notFoundOrNotMember);
    return found;
  }

  async rename(teamId: string, name: string, userId: string): Promise<TeamSummary> {
    await this.events.aroundTeam(teamId, () => this.db.update(teams).set({ name }).where(eq(teams.id, teamId)));
    return this.summary(teamId, userId);
  }

  /** Deletes the team: its documents go back to their owners' own space, and members lose them. */
  async remove(teamId: string): Promise<void> {
    await this.events.aroundTeam(teamId, async () => {
      const docIds = await this.docIds(teamId);
      const members = await this.db.select({ userId: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, teamId));
      await this.db.delete(teams).where(eq(teams.id, teamId));
      await this.access.enforce(docIds, { userIds: members.map((m) => m.userId) });
    });
  }

  async members(teamId: string): Promise<MemberSummary[]> {
    const rows = await this.db
      .select({ id: users.id, name: users.name, kind: users.kind, avatar: users.avatar, role: teamMembers.role, joinedAt: teamMembers.joinedAt })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, teamId))
      .orderBy(asc(teamMembers.joinedAt), asc(users.id));
    return rows.map((r) => ({ ...r, joinedAt: r.joinedAt.toISOString() }));
  }

  /** Changes a member's role; the last admin cannot step down. */
  async setRole(teamId: string, userId: string, role: TeamRole): Promise<MemberSummary> {
    await this.events.aroundTeam(teamId, () =>
      this.locked(teamId, async (tx) => {
        const current = await this.memberRole(tx, teamId, userId);
        if (current === 'admin' && role !== 'admin') await this.keepAnAdmin(tx, teamId);
        await tx
          .update(teamMembers)
          .set({ role })
          .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
      }),
    );
    const member = (await this.members(teamId)).find((m) => m.id === userId);
    if (!member) throw new NotFoundException(cloudTexts().teams.memberGone);
    return member;
  }

  /** Takes the member out (or lets it leave): its live connections to the team's documents close unless it keeps access another way. */
  async removeMember(teamId: string, userId: string): Promise<void> {
    await this.events.aroundTeam(teamId, async () => {
      await this.locked(teamId, async (tx) => {
        if ((await this.memberRole(tx, teamId, userId)) === 'admin') await this.keepAnAdmin(tx, teamId);
        await tx.delete(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
      });
      await this.access.enforce(await this.docIds(teamId), { userIds: [userId] });
    });
  }

  /**
   * Takes an account that is going away out of all its teams. A team of one person goes with it; in the others, its
   * diagrams go to the admin that has been there the longest. 409, with nothing changed, when it is the last admin of one.
   */
  async leaveAll(userId: string): Promise<void> {
    const all = await this.list(userId);
    const heirs = new Map<string, string>();
    for (const { id, name, members } of all) {
      if (members <= 1) continue;
      const heir = (await this.members(id)).find((member) => member.role === 'admin' && member.id !== userId);
      if (!heir) throw new ConflictException(cloudTexts().teams.lastAdminOf(name));
      heirs.set(id, heir.id);
    }
    for (const { id } of all) {
      const heir = heirs.get(id);
      if (heir === undefined) {
        await this.remove(id);
        continue;
      }
      await this.events.aroundTeam(id, () =>
        this.db
          .update(documents)
          .set({ ownerId: heir })
          .where(and(eq(documents.teamId, id), eq(documents.ownerId, userId))),
      );
      await this.removeMember(id, userId);
    }
  }

  async createInvite(teamId: string, role: TeamRole, expiresInDays: number, userId: string, origin: string): Promise<CreatedInvite> {
    const id = newId();
    const token = newId(18);
    const expiresAt = new Date(Date.now() + expiresInDays * DAY_MS);
    const [row] = await this.db.insert(invites).values({ id, tokenHash: hashToken(token), teamId, role, createdBy: userId, expiresAt }).returning();
    if (!row) throw new Error('No se pudo crear la invitación.');
    return { ...inviteSummary(row), token, url: inviteUrl(origin, token) };
  }

  async invites(teamId: string): Promise<InviteSummary[]> {
    const rows = await this.db.select().from(invites).where(eq(invites.teamId, teamId)).orderBy(desc(invites.createdAt));
    return rows.map(inviteSummary);
  }

  async revokeInvite(teamId: string, inviteId: string): Promise<void> {
    const deleted = await this.db
      .delete(invites)
      .where(and(eq(invites.teamId, teamId), eq(invites.id, inviteId)))
      .returning({ id: invites.id });
    if (deleted.length === 0) throw new NotFoundException(cloudTexts().teams.noInvite);
  }

  /** Joins the team the invite is for with its role; a member keeps the role it had. */
  async join(token: string, session: Session): Promise<TeamSummary> {
    if (session.via === 'token') throw new ForbiddenException(cloudTexts().teams.inviteNeedsBrowser);
    const [invite] = await this.db.select().from(invites).where(eq(invites.tokenHash, hashToken(token))).limit(1);
    if (!invite) throw new NotFoundException(cloudTexts().teams.inviteRevoked);
    if (invite.expiresAt <= new Date()) throw new GoneException(cloudTexts().teams.inviteExpired);
    this.canJoin(session);
    await this.events.aroundTeam(invite.teamId, () => this.db.insert(teamMembers).values({ teamId: invite.teamId, userId: session.user.id, role: invite.role }).onConflictDoNothing());
    return this.summary(invite.teamId, session.user.id);
  }

  /**
   * Moves the document into `teamId` (the caller must belong to it) or back to its owner's own space (null). Only who
   * manages the document may; members of the team it leaves lose it.
   */
  async moveDoc(access: Access, teamId: string | null): Promise<void> {
    const { doc, session } = access;
    if (!(await this.access.manages(access))) throw new ForbiddenException(cloudTexts().teams.moveManagerOnly);
    if (teamId !== null) {
      this.canJoin(session);
      await this.access.needTeam(session, teamId);
      if (doc.expiresAt !== null) throw new ConflictException(cloudTexts().teams.moveExpiring);
    }
    if (doc.teamId === teamId) return;
    const from = doc.teamId;
    if (teamId !== null) await this.rooms.forgetDeleted(doc.id, session.user.id);
    await this.events.aroundDocs([doc.id], async () => {
      await this.db.update(documents).set({ teamId }).where(eq(documents.id, doc.id));
      if (from === null) return;
      const left = await this.db.select({ userId: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, from));
      await this.access.enforce([doc.id], { userIds: left.map((m) => m.userId) });
    });
  }

  private async docIds(teamId: string): Promise<string[]> {
    const rows = await this.db.select({ id: documents.id }).from(documents).where(eq(documents.teamId, teamId));
    return rows.map((r) => r.id);
  }

  /** Runs `fn` with the team's row locked, so two admins changing roles at once cannot leave the team without one. */
  private locked(teamId: string, fn: (tx: Db) => Promise<void>): Promise<void> {
    return this.db.transaction(async (tx) => {
      const [team] = await tx.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId)).for('update');
      if (!team) throw new NotFoundException(cloudTexts().teams.gone);
      await fn(tx);
    });
  }

  private async memberRole(tx: Db, teamId: string, userId: string): Promise<TeamRole> {
    const [row] = await tx
      .select({ role: teamMembers.role })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
      .limit(1);
    if (!row) throw new NotFoundException(cloudTexts().teams.notMember);
    return row.role;
  }

  private async keepAnAdmin(tx: Db, teamId: string): Promise<void> {
    const admins = await tx.$count(teamMembers, and(eq(teamMembers.teamId, teamId), eq(teamMembers.role, 'admin')));
    if (admins <= 1) throw new ConflictException(cloudTexts().teams.lastAdmin);
  }
}

const inviteSummary = (row: typeof invites.$inferSelect): InviteSummary => ({ id: row.id, role: row.role, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString() });
