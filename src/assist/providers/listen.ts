import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import { backoff, promised, trying } from '../../effects.js';
import { NotJsonError } from './events.js';
import { LostConnection, RefusedRequest, StalledStream } from './failures.js';
import { chunksOf } from './lines.js';

/** A request whose answer comes in pieces. */
export interface Listening<T> {
  open: (signal: AbortSignal) => Promise<Response>;
  /** Why the other side said no. */
  refused: (res: Response) => Promise<Error>;
  read: (chunks: AsyncIterable<Uint8Array>) => AsyncIterable<T>;
  /** Takes a piece; true when no more are needed. */
  take: (piece: T) => boolean;
  /** How long the other side can be silent. */
  silenceMs?: number;
  signal: AbortSignal | undefined;
}

const RETRIES = 2;
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 20_000;
const RETRIED_STATUS: ReadonlySet<number> = new Set([429, 503, 529]);

const askedWait = (err: unknown): number | undefined => (err instanceof RefusedRequest ? err.retryAfterMs : undefined);

const goesAway = (err: unknown): boolean => err instanceof LostConnection || (err instanceof RefusedRequest && RETRIED_STATUS.has(err.status) && (err.retryAfterMs ?? 0) <= LONGEST_WAIT_MS);

/** Fails once `limitMs` go by after the last thing heard. */
const silence = (limitMs: number, heardAt: () => number): Effect.Effect<never, StalledStream> =>
  Effect.suspend(() => {
    const left = heardAt() + limitMs - Date.now();
    return left > 0 ? Effect.sleep(left).pipe(Effect.andThen(silence(limitMs, heardAt))) : Effect.fail(new StalledStream(limitMs / 1000));
  });

/** One try. Its connection closes when it ends, however it ends. */
const once = <T>({ open, refused, read, take, silenceMs }: Listening<T>): Effect.Effect<void, unknown> =>
  Effect.acquireUseRelease(
    Effect.sync(() => new AbortController()),
    ({ signal }) => {
      let heardAt = Date.now();
      let accepted = false;
      const connected = async <A>(work: () => Promise<A>): Promise<A> => {
        try {
          const got = await work();
          heardAt = Date.now();
          return got;
        } catch (err) {
          throw new LostConnection(err, accepted);
        }
      };
      const answer = trying(async () => {
        const res = await connected(() => open(signal));
        if (!res.ok) throw await refused(res);
        accepted = true;
        let pieces = 0;
        if (res.body !== null) {
          for await (const piece of read(chunksOf(res.body, connected))) {
            if (signal.aborted) return;
            pieces++;
            if (take(piece)) return;
          }
        }
        if (pieces === 0) throw new NotJsonError();
      });
      return silenceMs === undefined ? answer : Effect.raceFirst(answer, silence(silenceMs, () => heardAt));
    },
    (control) => Effect.sync(() => control.abort()),
  );

/** Gives the pieces of the answer as they come. What fails before the first one, and can go away on its own, is tried again. */
export function listen<T>(listening: Listening<T>): Promise<void> {
  let begun = false;
  const take = (piece: T): boolean => {
    const isEnough = listening.take(piece);
    begun = true;
    return isEnough;
  };
  const again = backoff<unknown>((err) => !begun && goesAway(err), { firstMs: FIRST_WAIT_MS, times: RETRIES }).pipe(
    Schedule.modifyDelay(({ input, duration }) => Effect.succeed(askedWait(input) ?? duration)),
  );
  return promised(once({ ...listening, take }).pipe(Effect.retry(again)), listening.signal);
}
