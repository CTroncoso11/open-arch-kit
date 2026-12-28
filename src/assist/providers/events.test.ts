import { describe, expect, it } from 'vitest';
import { bytesOf } from '../../test-utils/model-service.js';
import { DONE, eventsOf, NotJsonError, type ServiceEvent } from './events.js';

async function* pieces(text: string, size: number): AsyncGenerator<Uint8Array, void> {
  const bytes = bytesOf(text);
  for (let at = 0; at < bytes.length; at += size) yield bytes.slice(at, at + size);
}

async function read(text: string, size = text.length): Promise<ServiceEvent[]> {
  const events: ServiceEvent[] = [];
  for await (const event of eventsOf(pieces(text, size))) events.push(event);
  return events;
}

const EVENTS = [{ a: 'ñandú 🐦' }, { b: 'x\r\ny' }, DONE];
const STREAM = [': waiting', '', 'event: one', 'id: 7', `data: ${JSON.stringify(EVENTS[0])}`, '', `data:${JSON.stringify(EVENTS[1])}`, '', 'data: [DONE]', '', ''];

describe('eventsOf', () => {
  it.each(['\n', '\r\n', '\r'])('reads the same events wherever they are cut, with %j', async (eol) => {
    const text = STREAM.join(eol);
    for (let size = 1; size <= 40; size++) expect(await read(text, size)).toEqual(EVENTS);
  });

  it('joins the lines of the data of one event', async () => {
    expect(await read('data: {"a":\ndata: 1}\n\n')).toEqual([{ a: 1 }]);
  });

  it('gives a last event without its empty line only when it is whole', async () => {
    expect(await read('data: {"a":1}\n\ndata: [DONE]')).toEqual([{ a: 1 }, DONE]);
    expect(await read('data: {"a":1}\n\ndata: {"b":')).toEqual([{ a: 1 }]);
  });

  it('takes one plain JSON as one event, and a web page as none', async () => {
    expect(await read('{\n  "a": 1\n}\n', 2)).toEqual([{ a: 1 }]);
    expect(await read('<html>\n\n<p>data</p></html>')).toEqual([]);
    expect(await read('')).toEqual([]);
  });

  it('fails on an event that is not JSON', async () => {
    await expect(read('data: hello\n\n')).rejects.toBeInstanceOf(NotJsonError);
  });
});
