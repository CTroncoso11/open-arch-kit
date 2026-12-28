import { z } from 'zod';
import { IMAGE_MEDIA, type AssistantTurn, type ChatReply, type ToolCall } from './chat.js';

/* What goes between the editor and its local server, which asks the model when the key is there. */

/** Base64 of the biggest image that the services take (5 MB). */
const MAX_IMAGE = 7_000_000;

const PartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('image'),
    media: z.enum(IMAGE_MEDIA),
    data: z
      .string()
      .max(MAX_IMAGE)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }),
]);

const ToolCallSchema: z.ZodType<ToolCall> = z.object({ id: z.string(), name: z.string(), input: z.unknown(), broken: z.string().optional() });

const AssistantTurnSchema: z.ZodType<AssistantTurn> = z.object({ role: z.literal('assistant'), text: z.string(), calls: z.array(ToolCallSchema), raw: z.unknown().optional() });

const TurnSchema = z.union([
  z.object({ role: z.literal('user'), parts: z.array(PartSchema) }),
  AssistantTurnSchema,
  z.object({ role: z.literal('tools'), answers: z.array(z.object({ id: z.string(), parts: z.array(PartSchema), isError: z.literal(true).optional() })) }),
]);

export const ChatBodySchema = z.object({
  system: z.string(),
  turns: z.array(TurnSchema).min(1).max(500),
  tools: z.array(z.object({ name: z.string().min(1).max(64), description: z.string(), schema: z.record(z.string(), z.unknown()) })).max(64),
  /** Base URL of an OpenAI-compatible API (OpenAI, OpenRouter, Ollama, LM Studio, llama.cpp). */
  baseUrl: z.url().optional(),
});
export type ChatBody = z.infer<typeof ChatBodySchema>;

const ChatReplySchema: z.ZodType<ChatReply> = z.object({
  turn: AssistantTurnSchema,
  stop: z.enum(['end', 'tools', 'cut', 'refused']),
  usage: z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), cost: z.number().optional() }),
});

/** Each line of the answer: pieces of the text, and one last line with the reply or with what went wrong. */
export const ChatLineSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), piece: z.string() }),
  z.object({ type: z.literal('done'), reply: ChatReplySchema }),
  z.object({ type: z.literal('error'), status: z.number(), message: z.string(), missing: z.enum(['tools', 'images']).optional() }),
]);
export type ChatLine = z.infer<typeof ChatLineSchema>;
