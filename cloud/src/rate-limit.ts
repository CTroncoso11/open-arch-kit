import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { TicketsService } from './auth/tickets.service.js';
import { CONFIG, type CloudConfig, type Limits } from './config.js';
import { bearerToken } from './http.js';
import { cloudTexts } from '../../src/i18n/cloud.js';
import { networkOf } from '../../src/private-address.js';

const WINDOW_MS = 60_000;
/** Keys of one limiter at a time: past it the oldest one goes, and starts again from zero. */
const MAX_KEYS = 100_000;

interface Window {
  start: number;
  count: number;
}

/** At most `perWindow` hits per key in each fixed window. */
export class RateLimiter {
  /** In the order in which they started, so the ones that ended are the first. */
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly perWindow: number,
    private readonly windowMs = WINDOW_MS,
    private readonly now: () => number = Date.now,
  ) {}

  take(key: string): boolean {
    const now = this.now();
    this.prune(now);
    const current = this.windows.get(key);
    if (!current) {
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= this.perWindow;
  }

  private prune(now: number): void {
    for (const [key, { start }] of this.windows) {
      if (now - start < this.windowMs && this.windows.size < MAX_KEYS) return;
      this.windows.delete(key);
    }
  }
}

const PER_MINUTE = {
  guestLogin: 'guestLoginsPerMinute',
  createDoc: 'docsPerMinute',
  openLink: 'linkOpensPerMinute',
  viewLink: 'linkViewsPerMinute',
  connect: 'connectsPerMinute',
  connectClaim: 'connectClaimsPerMinute',
  join: 'joinsPerMinute',
  connections: 'connectionsPerMinute',
  createToken: 'tokensPerMinute',
  readPackage: 'packageReadsPerMinute',
  publishPackage: 'packagePublishesPerMinute',
  reportPackage: 'packageReportsPerMinute',
  packageAction: 'packageActionsPerMinute',
  mcpIp: 'mcpPerMinuteAndIp',
  mcpAccount: 'mcpPerMinute',
  appLogin: 'appLoginsPerMinute',
  appRegistration: 'appRegistrationsPerMinute',
  appToken: 'appTokensPerMinute',
} as const satisfies Record<string, keyof Limits>;
export type RateBucket = keyof typeof PER_MINUTE;
const BUCKETS = Object.keys(PER_MINUTE) as RateBucket[];

/** Per-IP limits on the requests of anonymous callers that create rows or read a document, and on those that call a provider. */
@Injectable()
export class RateLimitService {
  private readonly limiters: ReadonlyMap<RateBucket, RateLimiter>;

  constructor(
    @Inject(CONFIG) config: CloudConfig,
    @Inject(TicketsService) private readonly tickets: TicketsService,
  ) {
    this.limiters = new Map(BUCKETS.map((bucket) => [bucket, new RateLimiter(config.limits[PER_MINUTE[bucket]])]));
  }

  /** Whether `key`, an address or an account, is still within the bucket's limit for this minute. */
  allows(key: string, bucket: RateBucket): boolean {
    return this.limiters.get(bucket)?.take(networkOf(key)) ?? false;
  }

  /** Throws 429 once the caller passed the bucket's limit for this minute. An app that comes from inside counts by its account. */
  take(req: Pick<FastifyRequest, 'ip'> & Partial<Pick<FastifyRequest, 'headers'>>, bucket: RateBucket): void {
    const key = this.tickets.find(bearerToken(req.headers?.authorization))?.user.id ?? req.ip;
    if (!this.allows(key, bucket)) throw new HttpException(cloudTexts().http.tooManyRequests, HttpStatus.TOO_MANY_REQUESTS);
  }
}

/** Refills `rate` tokens per second up to `burst`; `take` spends them or reports that there are not enough. */
export class TokenBucket {
  private tokens: number;
  private at: number;

  constructor(
    private readonly rate: number,
    private readonly burst: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = burst;
    this.at = now();
  }

  take(amount = 1): boolean {
    const now = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.rate);
    this.at = now;
    if (this.tokens < amount) return false;
    this.tokens -= amount;
    return true;
  }
}
