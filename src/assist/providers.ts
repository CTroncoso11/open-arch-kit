import { z } from 'zod';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { aborted } from '../effects.js';
import type { Chat } from './chat.js';
import { AssistError } from './errors.js';
import { anthropicChat } from './providers/anthropic.js';
import { PROVIDERS, type ProviderConfig, type ProviderId } from './providers/config.js';
import { assistErrorOf } from './providers/failures.js';
import { openAiChat } from './providers/openai.js';

export { AssistError };
export { DEFAULT_ANTHROPIC_MODEL, DEFAULT_OPENAI_BASE_URL, PROVIDERS, type FetchLike, type ProviderConfig, type ProviderId } from './providers/config.js';

/** Parses the provider name in the assistant settings and headers; empty means Anthropic. */
export function parseProvider(raw: string | undefined): ProviderId {
  if (raw === undefined || raw === '') return 'anthropic';
  const parsed = z.enum(PROVIDERS).safeParse(raw);
  if (!parsed.success) throw new AssistError(400, serverTexts().assist.unknownProvider(raw, PROVIDERS));
  return parsed.data;
}

/** One conversation with a model. It remembers what its service does not take, so keep it for all the steps. */
export function chatWith(cfg: ProviderConfig): Chat {
  const isAnthropic = cfg.provider === 'anthropic';
  const name = isAnthropic ? 'Anthropic' : (cfg.name ?? serverTexts().assist.theProvider);
  const chat = isAnthropic ? anthropicChat(cfg) : openAiChat(cfg, name);
  return async (request) => {
    try {
      return await chat(request);
    } catch (err) {
      throw request.signal?.aborted ? aborted() : assistErrorOf(err, cfg, name, request);
    }
  };
}
