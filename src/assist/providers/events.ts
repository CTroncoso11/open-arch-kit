import type { Json } from 'oak-format/engine/model/model.js';
import { linesOf } from './lines.js';

/** The `[DONE]` that ends the stream of the OpenAI-compatible services. */
export const DONE = Symbol('done');
export type ServiceEvent = Json | typeof DONE;

/** An event of the stream whose data is not JSON. */
export class NotJsonError extends Error {}

const jsonOf = (text: string): Json => {
  const value: Json = JSON.parse(text);
  return value;
};

function eventOf(data: string): ServiceEvent {
  if (data.trim() === '[DONE]') return DONE;
  try {
    return jsonOf(data);
  } catch {
    throw new NotJsonError();
  }
}

function lastEvent(data: string): ServiceEvent | undefined {
  try {
    return eventOf(data);
  } catch {
    return undefined;
  }
}

/**
 * The data of each server-sent event. A service that takes no streaming answers with one plain JSON, which counts as one
 * event. The end can cut an event: it is given when it is whole, and left out when it is not.
 */
export async function* eventsOf(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<ServiceEvent, void> {
  let data: string[] = [];
  const plain: string[] = [];
  let any = false;
  for await (const line of linesOf(chunks)) {
    if (line.startsWith('data:')) {
      data.push(line.slice(line.startsWith('data: ') ? 6 : 5));
    } else if (line === '' && data.length > 0) {
      any = true;
      yield eventOf(data.join('\n'));
      data = [];
    } else if (!any && !/^(?::|event:|id:|retry:|$)/.test(line)) {
      plain.push(line);
    }
  }
  const last = lastEvent((data.length > 0 ? data : plain).join('\n'));
  if (last !== undefined) yield last;
}
