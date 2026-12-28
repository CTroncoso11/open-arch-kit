import { isObject } from 'oak-format/engine/model/model.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { reasonOf } from '../../effects.js';
import { assistServiceTexts } from '../../i18n/assist-service.js';
import { AssistError, type MissingSkill } from '../errors.js';
import type { ChatRequest } from '../chat.js';
import type { ProviderConfig } from './config.js';
import { NotJsonError, type ServiceEvent } from './events.js';

/** The service said no. Its words are only for deciding what to do: they can hold anything, the key too. */
export class RefusedRequest extends Error {
  constructor(
    readonly status: number,
    readonly words: string,
    readonly retryAfterMs?: number,
  ) {
    super();
  }
}

/** The connection failed; `answering` when the service had already accepted the request. */
export class LostConnection extends Error {
  constructor(
    readonly reason: unknown,
    readonly answering: boolean,
  ) {
    super();
  }
}

export class StalledStream extends Error {
  constructor(readonly seconds: number) {
    super();
  }
}

const STATUS_OF_TYPE: Readonly<Record<string, number>> = {
  invalid_request_error: 400,
  authentication_error: 401,
  permission_error: 403,
  not_found_error: 404,
  request_too_large: 413,
  rate_limit_error: 429,
  timeout_error: 504,
  overloaded_error: 529,
};

/** A service that already answered 200 can only tell its failure inside the stream. */
export function failureIn(event: ServiceEvent): RefusedRequest | undefined {
  if (!isObject(event)) return undefined;
  const { error } = event;
  if (typeof error === 'string' && error !== '') return new RefusedRequest(500, error);
  if (!isObject(error)) return undefined;
  const code = [error.code, error.status].map(Number).find((status) => status >= 400 && status < 600);
  return new RefusedRequest(code ?? STATUS_OF_TYPE[String(error.type)] ?? 500, JSON.stringify(error));
}

/** Some services answer 500 to what their model cannot take (llama.cpp). */
const MISSING_STATUS: ReadonlySet<number> = new Set([400, 404, 422, 500, 501]);
/** What comes after is often the request itself, which names everything. */
const WORDS_READ = 2000;
const CANNOT = /support|unknown|unrecognized|unexpected|requires|no endpoints|missing data|extra inputs|not (?:available|enabled|allowed|permitted|valid)/i;
const ABOUT: Readonly<Record<MissingSkill, RegExp>> = {
  images: /image|vision|multi-?modal/i,
  tools: /\btools?\b|tool[_ -]?(?:choice|use|call)|\bfunctions?\b/i,
};

const asksWith = (request: ChatRequest): MissingSkill[] => {
  const parts = request.turns.flatMap((turn) => (turn.role === 'user' ? turn.parts : turn.role === 'tools' ? turn.answers.flatMap((answer) => answer.parts) : []));
  return [...(parts.some((part) => part.type === 'image') ? (['images'] as const) : []), ...(request.tools.length > 0 ? (['tools'] as const) : [])];
};

function missingIn({ status, words }: RefusedRequest, request: ChatRequest): MissingSkill | undefined {
  const start = words.slice(0, WORDS_READ);
  if (!MISSING_STATUS.has(status) || !CANNOT.test(start)) return undefined;
  return asksWith(request).find((skill) => ABOUT[skill].test(start));
}

/** Gemini answers 400 to a key it does not know, and only the body says so. */
const blamesKey = ({ status, words }: RefusedRequest): boolean => status === 401 || status === 403 || (status === 400 && /api[ _]key/i.test(words));

function refusalOf(refused: RefusedRequest, name: string, request: ChatRequest): AssistError {
  const t = serverTexts().assist;
  const { status } = refused;
  if (blamesKey(refused)) return new AssistError(401, t.keyRejected(name, status));
  const missing = missingIn(refused, request);
  if (missing !== undefined) return new AssistError(400, t.answered(name, status), missing);
  if (status === 429) return new AssistError(429, t.rateLimited(name));
  if (status === 404) return new AssistError(400, t.notFound(name));
  if (status === 503 || status === 529) return new AssistError(502, assistServiceTexts().overloaded(name));
  return new AssistError(502, t.answered(name, status));
}

function withoutKey(text: string, key: string | undefined): string {
  const secrets = [key, key?.trim()].filter((secret) => secret !== undefined && secret !== '');
  return secrets.reduce<string>((out, secret) => out.split(secret ?? '').join('***'), text);
}

export const endedEarly = (name: string): AssistError => new AssistError(502, assistServiceTexts().endedEarly(name));

/** What a person reads of a failure. Never the words of the service: the base URL may point at something that is not a model. */
export function assistErrorOf(err: unknown, cfg: ProviderConfig, name: string, request: ChatRequest): AssistError {
  const t = serverTexts().assist;
  if (err instanceof AssistError) return err;
  if (err instanceof RefusedRequest) return refusalOf(err, name, request);
  if (err instanceof NotJsonError) return new AssistError(502, t.notJson(name));
  if (err instanceof StalledStream) return new AssistError(502, t.unreachable(name, `timeout, ${err.seconds} s`));
  if (err instanceof LostConnection && err.answering) return endedEarly(name);
  const reason = err instanceof LostConnection ? err.reason : err;
  if (cfg.browser && reason instanceof TypeError) return new AssistError(502, t.refusesBrowser(name));
  return new AssistError(502, t.unreachable(name, withoutKey(reasonOf(reason), cfg.key)));
}
