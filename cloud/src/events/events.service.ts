import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import type { ServerResponse } from 'node:http';
import { CONFIG, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { documents, sessionAccess, sessions, teamMembers } from '../db/schema.js';
import type { Session } from '../auth/sessions.service.js';
import { DOCS_CHANGED } from '../../../src/sync/protocol.js';

/** A comment line every so often keeps proxies from closing a quiet stream. */
const HEARTBEAT_MS = 25_000;
/** What a browser waits before it reconnects a dropped stream. */
const RETRY_MS = 3_000;
/** Streams one user may hold open (tabs, devices); a new one past it closes the oldest. */
export const MAX_STREAMS_PER_USER = 16;

interface Stream {
  userId: string;
  sessionToken: string;
  res: ServerResponse;
}

const unique = (ids: Iterable<string | null>): string[] => [...new Set([...ids].filter((id): id is string => id !== null))];

/**
 * Per-user server-sent events: `docs-changed` reaches every user whose document list (or teams) a change touched, so
 * the panel lists again at once instead of on its next poll. In local mode every user lists every document.
 */
@Injectable()
export class EventsService implements OnModuleDestroy {
  private readonly streams = new Map<string, Set<Stream>>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
  ) {
    this.heartbeat = setInterval(() => this.write(this.all(), ': ping\n\n'), HEARTBEAT_MS).unref();
  }

  /** Keeps the response open as the session's event stream until the client leaves. */
  open(session: Session, res: ServerResponse): void {
    const stream: Stream = { userId: session.user.id, sessionToken: session.token, res };
    const own = this.streams.get(stream.userId) ?? new Set<Stream>();
    this.streams.set(stream.userId, own);
    if (own.size >= MAX_STREAMS_PER_USER) {
      const [oldest] = own;
      if (oldest) this.drop(oldest, true);
    }
    own.add(stream);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: ${RETRY_MS}\n\n`);
    res.on('close', () => this.drop(stream, false));
  }

  /** Ends the streams of a session that ended (logout, revoked token). */
  end(sessionToken: string): void {
    for (const stream of this.all()) if (stream.sessionToken === sessionToken) this.drop(stream, true);
  }

  /** Runs `change` and tells everyone who listed one of `docIds` before or after it. */
  async aroundDocs<T>(docIds: readonly string[], change: () => Promise<T>): Promise<T> {
    const before = await this.docAudience(docIds);
    const result = await change();
    this.notify([...before, ...(await this.docAudience(docIds))]);
    return result;
  }

  /** Runs `change` and tells the team's members, before and after it, and everyone who listed one of its documents. */
  async aroundTeam<T>(teamId: string, change: () => Promise<T>): Promise<T> {
    const docs = await this.db.select({ id: documents.id }).from(documents).where(eq(documents.teamId, teamId));
    const docIds = docs.map((d) => d.id);
    const audience = async (): Promise<string[]> => [...(await this.members(teamId)), ...(await this.docAudience(docIds))];
    const before = await audience();
    const result = await change();
    this.notify([...before, ...(await audience())]);
    return result;
  }

  /** Sends `docs-changed` to the users' open streams (to everyone's in local mode). */
  notify(userIds: readonly string[]): void {
    const targets = this.config.mode === 'local' ? this.all() : unique(userIds).flatMap((id) => [...(this.streams.get(id) ?? [])]);
    this.write(targets, `event: ${DOCS_CHANGED}\ndata: {}\n\n`);
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);
    for (const stream of this.all()) this.drop(stream, true);
  }

  /** Who lists the documents: owners, the Google users their guest owners became, team members and sessions that opened a link. */
  private async docAudience(docIds: readonly string[]): Promise<string[]> {
    if (this.config.mode === 'local' || docIds.length === 0) return [];
    const ids = [...docIds];
    const docs = await this.db.select({ ownerId: documents.ownerId, teamId: documents.teamId }).from(documents).where(inArray(documents.id, ids));
    const owners = docs.map((d) => d.ownerId);
    const teamIds = unique(docs.map((d) => d.teamId));
    const members = teamIds.length === 0 ? [] : await this.db.select({ userId: teamMembers.userId }).from(teamMembers).where(inArray(teamMembers.teamId, teamIds));
    const signedIn = owners.length === 0 ? [] : await this.db.select({ userId: sessions.userId }).from(sessions).where(inArray(sessions.guestUserId, owners));
    const linked = await this.db.select({ userId: sessions.userId }).from(sessionAccess).innerJoin(sessions, eq(sessions.token, sessionAccess.token)).where(inArray(sessionAccess.docId, ids));
    return unique([...owners, ...[...members, ...signedIn, ...linked].map((r) => r.userId)]);
  }

  private async members(teamId: string): Promise<string[]> {
    const rows = await this.db.select({ userId: teamMembers.userId }).from(teamMembers).where(eq(teamMembers.teamId, teamId));
    return rows.map((r) => r.userId);
  }

  private all(): Stream[] {
    return [...this.streams.values()].flatMap((own) => [...own]);
  }

  private write(targets: readonly Stream[], chunk: string): void {
    for (const { res } of targets) if (!res.writableEnded) res.write(chunk);
  }

  private drop(stream: Stream, close: boolean): void {
    const own = this.streams.get(stream.userId);
    own?.delete(stream);
    if (own?.size === 0) this.streams.delete(stream.userId);
    if (close && !stream.res.writableEnded) stream.res.end();
  }
}
