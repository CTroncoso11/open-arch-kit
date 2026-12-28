import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { DB, type Db } from '../db/client.js';
import { apiTokens, users, type UserRow } from '../db/schema.js';
import { newId, newToken } from '../ids.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

const TOKEN_PREFIX = 'oak_';
/** last_used_at is written at most this often per token, so busy clients do not write on every request. */
const TOUCH_MS = 60_000;

export interface TokenSummary {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CreatedToken {
  id: string;
  token: string;
}

export interface TokenOwner {
  id: string;
  user: UserRow;
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Personal API tokens: only their hash is stored, and the token itself is shown once when it is made. */
@Injectable()
export class TokensService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(userId: string, name: string): Promise<CreatedToken> {
    const id = newId();
    const token = `${TOKEN_PREFIX}${newToken()}`;
    await this.db.insert(apiTokens).values({ id, userId, name, tokenHash: hashToken(token) });
    return { id, token };
  }

  async list(userId: string): Promise<TokenSummary[]> {
    const rows = await this.db.select().from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt));
    return rows.map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null }));
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.db
      .delete(apiTokens)
      .where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, id)))
      .returning({ id: apiTokens.id });
    if (deleted.length === 0) throw new NotFoundException(cloudTexts().auth.noToken);
  }

  /** The token's id and owner, or undefined when it is unknown or revoked; notes when it was used. */
  async owner(token: string, now = new Date()): Promise<TokenOwner | undefined> {
    const [row] = await this.db
      .select({ id: apiTokens.id, lastUsedAt: apiTokens.lastUsedAt, user: users })
      .from(apiTokens)
      .innerJoin(users, eq(users.id, apiTokens.userId))
      .where(eq(apiTokens.tokenHash, hashToken(token)))
      .limit(1);
    if (!row) return undefined;
    await this.touch(row, now);
    return { id: row.id, user: row.user };
  }

  /** Notes that a token was used. */
  async touch({ id, lastUsedAt }: { id: string; lastUsedAt: Date | null }, now = new Date()): Promise<void> {
    if (!lastUsedAt || now.getTime() - lastUsedAt.getTime() >= TOUCH_MS) await this.db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, id));
  }
}
