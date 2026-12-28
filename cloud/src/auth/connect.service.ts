import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AGENT_NAMES, type ConnectClaim, type ConnectRequest, type ConnectStarted } from '../../../src/connect/contract.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { newToken } from '../ids.js';
import { hashToken, TokensService } from './tokens.service.js';

export const CONNECT_MS = 10 * 60_000;
/** Oldest out first: nobody fills the memory by asking. */
const MAX_PENDING = 5000;
/** Without the letters and digits that look alike. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Pending extends ConnectRequest {
  deviceHash: string;
  expiresAt: number;
  approvedBy?: string;
}

const newCode = (): string => Array.from({ length: 8 }, (_, i) => `${i === 4 ? '-' : ''}${LETTERS[randomInt(LETTERS.length)]}`).join('');

/**
 * Lets the agents of a computer into an account without copying a token: the terminal asks, the user approves its code
 * in the browser, and the terminal takes the tokens once. It lives in memory: after a restart, the user asks again.
 */
@Injectable()
export class ConnectService {
  private readonly pending = new Map<string, Pending>();

  constructor(@Inject(TokensService) private readonly tokens: TokensService) {}

  start(request: ConnectRequest, now = Date.now()): ConnectStarted {
    for (const [code, { expiresAt }] of this.pending) if (expiresAt <= now || this.pending.size >= MAX_PENDING) this.pending.delete(code);
    const device = newToken();
    const code = newCode();
    this.pending.set(code, { ...request, agents: [...new Set(request.agents)], deviceHash: hashToken(device), expiresAt: now + CONNECT_MS });
    return { device, code, seconds: CONNECT_MS / 1000 };
  }

  /** What the terminal with this code asked for. An approved one cannot be approved again. */
  find(code: string, now = Date.now()): ConnectRequest {
    const { agents, computer } = this.open(code, now);
    return { agents, computer };
  }

  approve(code: string, userId: string, now = Date.now()): void {
    this.open(code, now).approvedBy = userId;
  }

  cancel(code: string, now = Date.now()): void {
    this.open(code, now);
    this.pending.delete(code);
  }

  /** The tokens, one per agent, for the terminal that asked. They are made here, so they are never kept in clear. */
  async claim(device: string, now = Date.now()): Promise<ConnectClaim> {
    const deviceHash = hashToken(device);
    const [code, found] = [...this.pending].find(([, p]) => p.deviceHash === deviceHash && p.expiresAt > now) ?? [];
    if (!code || !found) throw new NotFoundException(cloudTexts().auth.connectGone);
    const { approvedBy, agents, computer } = found;
    if (!approvedBy) return { state: 'waiting' };
    this.pending.delete(code);
    const made = await Promise.all(
      agents.map(async (agent) => [agent, (await this.tokens.create(approvedBy, [AGENT_NAMES[agent], computer].filter(Boolean).join(' · '))).token] as const),
    );
    return { state: 'approved', tokens: Object.fromEntries(made) };
  }

  private open(code: string, now: number): Pending {
    const found = this.pending.get(code.toUpperCase());
    if (!found || found.expiresAt <= now || found.approvedBy) throw new NotFoundException(cloudTexts().auth.connectGone);
    return found;
  }
}
