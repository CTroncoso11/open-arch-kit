import type { IncomingMessage, ServerResponse } from 'node:http';
import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { AssistError } from './assist/errors.js';
import type { Chat } from './assist/chat.js';
import { ChatBodySchema, type ChatLine } from './assist/wire.js';
import { promised, trying } from './effects.js';
import { answerChat, chatFor } from './live-assist.js';
import { isLoopbackAddress } from './http-guard.js';
import { HttpError } from 'oak-format/engine/failure.js';
import { header, json, readBody, type Routes } from './live-http.js';

export const AgentViewBodySchema = z.object({ file: z.string().min(1).optional(), ids: z.array(z.string().max(500)).max(200).default([]) });

export interface AgentViewEvent {
  file: string;
  ids: string[];
}

/** A named SSE event: tabs showing `file` fit their canvas to `ids` (the whole drawing when empty). */
export const viewMessage = (event: AgentViewEvent): string => `event: view\ndata: ${JSON.stringify(event)}\n\n`;

export interface AgentRouteContext {
  root: string;
  /** The file to act on: the given one, else the file open in the last active panel tab. */
  targetFile: (file: string | undefined) => { abs: string; rel: string };
  emit: (payload: string) => void;
}

/** The images that a conversation gathers; the services take no more than this in one request. */
const MAX_CHAT_BODY = 32 * 1024 * 1024;

/** Ends when the one who asked leaves. */
const closed = (res: ServerResponse): Effect.Effect<void> =>
  Effect.callback((resume) => {
    const end = (): void => resume(Effect.void);
    if (res.closed) return end();
    res.once('close', end);
    return Effect.sync(() => res.off('close', end));
  });

async function chatOf(req: IncomingMessage, baseUrl: string | undefined): Promise<Chat> {
  try {
    return await chatFor(baseUrl, {
      key: header(req, 'x-oak-ai-key'),
      provider: header(req, 'x-oak-ai-provider'),
      model: header(req, 'x-oak-ai-model'),
      remote: !isLoopbackAddress(req.socket.remoteAddress),
    });
  } catch (err) {
    if (err instanceof AssistError) throw new HttpError(err.status, err.message);
    throw err;
  }
}

/** POST /api/agent/view and POST /api/assist/chat (key, provider and model come in x-oak-ai-* headers; the key is never logged). */
export function agentRoutes(ctx: AgentRouteContext): Routes {
  return {
    'POST /api/agent/view': async (req, res) => {
      const body = AgentViewBodySchema.parse(await readBody(req));
      const { rel } = ctx.targetFile(body.file);
      ctx.emit(viewMessage({ file: rel, ids: body.ids }));
      json(res, 200, { ok: true });
    },
    'POST /api/assist/chat': async (req, res) => {
      const body = ChatBodySchema.parse(await readBody(req, MAX_CHAT_BODY));
      const chat = await chatOf(req, body.baseUrl);
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
      res.flushHeaders();
      const write = (line: ChatLine): void => void (res.destroyed || res.write(`${JSON.stringify(line)}\n`));
      await promised(Effect.raceFirst(trying((signal) => answerChat(chat, body, write, signal)), closed(res)));
      res.end();
    },
  };
}
