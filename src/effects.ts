import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schedule from 'effect/Schedule';

/**
 * What the code that talks to the outside (databases, the export browser, the collaborative server, the models) shares: which
 * failures may go away on their own and how long to wait before trying again. Effect stays inside those modules; what
 * they export are plain promises.
 */

/** A failure of something outside this process. */
export class OutsideFailure extends Data.TaggedError('OutsideFailure')<{
  message: string;
  /** It may go away on its own, so trying again makes sense. */
  transient: boolean;
  /** HTTP status, when a server answered. */
  status?: number;
  /** How long the server asked to wait. */
  retryAfterMs?: number;
  cause?: unknown;
}> {}

/** Nothing reached the other side, so even a request that must not run twice can be sent again. */
const NEVER_SENT = new Set(['ECONNREFUSED', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

const CONNECTION_LOST = new Set([
  ...NEVER_SENT,
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_SOCKET',
  // PostgreSQL: starting up or shutting down, too many clients, connection failures.
  '57P01',
  '57P02',
  '57P03',
  '53300',
  '08001',
  '08003',
  '08006',
  // MySQL and MariaDB.
  'PROTOCOL_CONNECTION_LOST',
  'ER_CON_COUNT_ERROR',
  // SQL Server.
  'ESOCKET',
]);

/** The other side answered with a certificate that is not trusted: the answer is the same however many times it is asked. */
const UNTRUSTED_CERTIFICATE = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'CERT_REVOKED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** An error and those it wraps: `cause`, `originalError` (mssql) and the `errors` of an AggregateError. */
function* chain(error: unknown, depth = 0): Generator<Record<string, unknown>> {
  if (!isObject(error) || depth > 5) return;
  yield error;
  yield* chain(error.cause, depth + 1);
  yield* chain(error.originalError, depth + 1);
  if (Array.isArray(error.errors)) for (const inner of error.errors) yield* chain(inner, depth + 1);
}

const hasCode = (error: unknown, codes: ReadonlySet<string>): boolean => [...chain(error)].some((e) => typeof e.code === 'string' && codes.has(e.code));

export const neverSent = (error: unknown): boolean => hasCode(error, NEVER_SENT);

export const hasUntrustedCertificate = (error: unknown): boolean =>
  hasCode(error, UNTRUSTED_CERTIFICATE) ||
  // The MySQL driver writes its own code over the one of the certificate.
  [...chain(error)].some((e) => e.code === 'HANDSHAKE_SSL_ERROR' && typeof e.message === 'string' && /certificate/i.test(e.message));

export const isTransient = (error: unknown): boolean =>
  error instanceof OutsideFailure ? error.transient : hasCode(error, CONNECTION_LOST) && !hasUntrustedCertificate(error);

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The most telling text of an error: `fetch failed` and an AggregateError without a message hide the reason in what they wrap. */
export function reasonOf(error: unknown): string {
  const inner = [...chain(error)].slice(1).find((e) => (typeof e.message === 'string' && e.message !== '') || typeof e.code === 'string');
  if (inner === undefined) return messageOf(error);
  return typeof inner.message === 'string' && inner.message !== '' ? inner.message : String(inner.code);
}

export const outsideFailure = (cause: unknown): OutsideFailure =>
  cause instanceof OutsideFailure ? cause : new OutsideFailure({ message: messageOf(cause), transient: isTransient(cause), cause });

/** How long an answer asks to wait: its Retry-After, in seconds or as a date. */
export function askedWaitMs(value: string | null, now = Date.now()): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const seconds = Number(value);
  const ms = Number.isNaN(seconds) ? Date.parse(value) - now : seconds * 1000;
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

/** Runs a promise that may fail for reasons outside this process. */
export const attempt = <A>(run: (signal: AbortSignal) => PromiseLike<A> | A): Effect.Effect<A, OutsideFailure> =>
  Effect.tryPromise({ try: async (signal) => run(signal), catch: outsideFailure });

/** `attempt` for who tells its own failures apart: they come as they were thrown. */
export const trying = <A>(run: (signal: AbortSignal) => PromiseLike<A> | A): Effect.Effect<A, unknown> => Effect.tryPromise({ try: async (signal) => run(signal), catch: (err) => err });

export const aborted = (): DOMException => new DOMException('', 'AbortError');

/** Runs an effect for code that uses promises. `signal` stops it at once with an AbortError, whatever goes on behind; what fails is thrown as it is. */
export async function promised<A, E>(work: Effect.Effect<A, E>, signal?: AbortSignal): Promise<A> {
  if (signal?.aborted) throw aborted();
  const exit = await Effect.runPromiseExit(work, signal ? { signal } : undefined);
  if (Exit.isSuccess(exit)) return exit.value;
  throw signal?.aborted ? aborted() : Cause.squash(exit.cause);
}

/** Closes something without letting a failure or a close that never ends get in the way. */
export const closeQuietly = (close: () => PromiseLike<unknown> | unknown, limitMs = 1000): Effect.Effect<void> =>
  attempt(close).pipe(Effect.interruptible, Effect.timeout(limitMs), Effect.ignore);

/** Times something is tried again after a transient failure. */
export const TRANSIENT_RETRIES = 3;

interface Patience {
  firstMs?: number;
  times?: number;
}

/** Waits about 0.2, 0.4 and 0.8 s between tries, with some randomness so that many clients do not come back at once. */
export const backoff = <E = OutsideFailure>(retries: (error: E) => boolean = isTransient, { firstMs = 200, times = TRANSIENT_RETRIES }: Patience = {}): Schedule.Schedule<unknown, E> =>
  Schedule.exponential(firstMs).pipe(
    Schedule.jittered,
    Schedule.upTo({ times }),
    Schedule.setInputType<E>(),
    Schedule.while(({ input }) => retries(input)),
  );