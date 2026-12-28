import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/** Time for a person who is looking at another thing. */
const ANSWER_TIMEOUT_MS = 10 * 60_000;
const QUOTED_MAX = 80;

export type PersonAnswer = 'yes' | 'no' | 'unanswered' | 'cannot-ask';

export interface PersonQuestion {
  text: string;
  /** What the box says that the person ticks to say yes. */
  yes: string;
}

/**
 * Asks the person through the client. The model does not see the question and has no argument that answers it. Accepting
 * is not enough: the box starts empty, so a client that accepts by itself does not say yes for anyone.
 */
export async function askPerson(server: McpServer, { text, yes }: PersonQuestion, signal?: AbortSignal): Promise<PersonAnswer> {
  if (!server.server.getClientCapabilities()?.elicitation?.form) return 'cannot-ask';
  try {
    const { action, content } = await server.server.elicitInput(
      {
        message: text,
        requestedSchema: { type: 'object', properties: { confirm: { type: 'boolean', title: yes, default: false } }, required: ['confirm'] },
      },
      { timeout: ANSWER_TIMEOUT_MS, ...(signal ? { signal } : {}) },
    );
    return action === 'accept' && content?.confirm === true ? 'yes' : 'no';
  } catch {
    return 'unanswered';
  }
}

/** A text of a document inside a question: on one line, short, and without what closes its quotes, hides letters or makes a link. */
export function quotedTitle(title: string): string {
  const plain = title
    .replace(/[\p{C}\p{Z}\s]+/gu, ' ')
    .replace(/[«»"“”„‟<>[\]`]/g, "'")
    .replace(/:\/\//g, ' ')
    .trim();
  const letters = [...plain];
  return `«${letters.length > QUOTED_MAX ? `${letters.slice(0, QUOTED_MAX).join('')}…` : plain || 'sin título'}»`;
}
