import { DrizzleQueryError } from 'drizzle-orm/errors';

/** Postgres and network codes of a database that is away, or too busy to answer in time. */
const AWAY = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', '57P01', '57P02', '57P03', '57014', '55P03', '53300', '25P03']);
/** What `pg` says without a code. */
const AWAY_TEXT = /^(?:timeout exceeded when trying to connect|Connection terminated|Query read timeout|Client has encountered a connection error)/;

const causes = (err: unknown): unknown[] => {
  const all: unknown[] = [];
  for (let next = err; next !== undefined && next !== null && !all.includes(next); next = next instanceof Error ? next.cause : undefined) all.push(next);
  return all;
};

const codeOf = (err: unknown): string | undefined => (err instanceof Error && 'code' in err && typeof err.code === 'string' ? err.code : undefined);

/** Whether the work failed because the database is away or did not answer in time: the same work can go well later. */
export const isDatabaseAway = (err: unknown): boolean =>
  causes(err).some((cause) => {
    const code = codeOf(cause);
    return (code !== undefined && (AWAY.has(code) || /^08/.test(code))) || (cause instanceof Error && AWAY_TEXT.test(cause.message));
  });

export const isLockTimeout = (err: unknown): boolean => causes(err).some((cause) => codeOf(cause) === '55P03');

/** The cause of a failure in one line, for the log. A failed query carries its parameters in its message (the text of a diagram, the key of a session): never those. */
export function failureReason(err: unknown): string {
  const cause = causes(err).find((c) => !(c instanceof DrizzleQueryError));
  if (cause === undefined) return 'consulta fallida';
  const code = codeOf(cause);
  const message = cause instanceof Error ? cause.message : String(cause);
  return code === undefined || message.includes(code) ? message : `${code} ${message}`;
}

/** The same with the places in the code it came from. */
export function failureTrace(err: unknown): string {
  if (!(err instanceof Error) || err.stack === undefined) return failureReason(err);
  const at = err.stack.indexOf(err.message);
  const places = at < 0 ? '' : err.stack.slice(at + err.message.length);
  return `${failureReason(err)}${places}`;
}
