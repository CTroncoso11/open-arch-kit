import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AGENT_NAMES, type ConnectClaim, type ConnectRequest, type ConnectStarted } from '../../../src/connect/contract.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { newToken } from '../ids.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { WaitingList } from '../oauth/waiting-list.js';
import { networksOf } from '../../../src/private-address.js';
import { hashToken, TokensService } from './tokens.service.js';

export const CONNECT_MS = 10 * 60_000;
/** Without the letters and digits that look alike. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Pending extends ConnectRequest {
  deviceHash: string;
  approvedBy?: string;
}

const newCode = (): string => Array.from({ length: 8 }, (_, i) => `${i === 4 ? '-' : ''}${LETTERS[randomInt(LETTERS.length)]}`).join('');

/**
 * Lets the agents of a computer into an account without copying a token: the terminal asks, the user approves its code
 * in the browser, and the terminal takes the tokens once. It lives in memory: after a restart, the user asks again.
 */
@Injectable()
export class ConnectService {
  /** By code. Nobody loses a place because others ask: when it is full, the network that asked the most gives one. */
  private readonly pending: WaitingList<Pending>;

  constructor(
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(CONFIG) private readonly config: CloudConfig,
  ) {
    const { connectRequestsPerIp, connectRequestsPerSite, connectRequests } = config.limits;
    this.pending = new WaitingList({ each: [connectRequestsPerIp, connectRequestsPerSite], all: connectRequests });
  }

  start(request: ConnectRequest, ip: string, now = Date.now()): ConnectStarted {
    const code = newCode();
    // With the code in front, the terminal finds its request without a look at the others.
    const device = `${code}.${newToken()}`;
    const item = { value: { ...request, agents: [...new Set(request.agents)], deviceHash: hashToken(device) }, owners: networksOf(ip), expiresAt: now + CONNECT_MS };
    if (this.pending.size >= this.config.limits.connectRequests) this.pending.dropFromBiggest();
    if (!this.pending.add(code, item, now)) throw new HttpException(cloudTexts().http.tooManyRequests, HttpStatus.TOO_MANY_REQUESTS);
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
    this.pending.delete(code.toUpperCase());
  }

  /** The tokens, one per agent, for the terminal that asked. They are made here, so they are never kept in clear. */
  async claim(device: string, now = Date.now()): Promise<ConnectClaim> {
    const [code = ''] = device.split('.');
    const found = this.pending.find(code, now);
    if (!found || found.deviceHash !== hashToken(device)) throw new NotFoundException(cloudTexts().auth.connectGone);
    const { approvedBy, agents, computer } = found;
    if (!approvedBy) return { state: 'waiting' };
    this.pending.delete(code);
    const made = await this.tokens.create(
      approvedBy,
      agents.map((agent) => [AGENT_NAMES[agent], computer].filter(Boolean).join(' · ')),
    );
    return { state: 'approved', tokens: Object.fromEntries(agents.map((agent, i) => [agent, made[i]?.token])) };
  }

  private open(code: string, now: number): Pending {
    const found = this.pending.find(code.toUpperCase(), now);
    if (!found || found.approvedBy) throw new NotFoundException(cloudTexts().auth.connectGone);
    return found;
  }
}
