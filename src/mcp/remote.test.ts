import { describe, expect, it } from 'vitest';
import { fitResult } from './fit-result.js';
import { answerRemote } from './remote.js';
import { ok, type Data } from './result.js';

const MAX = 1000;

/** What a client gets: the text and the data have to be the same. */
function given(data: Data, png?: Buffer): { data: Data; result: Data } {
  const result = fitResult({ ...ok(data, png) }, MAX);
  const [first] = result.content as { text: string }[];
  const read = JSON.parse(first?.text ?? '') as Data;
  expect(result.structuredContent).toEqual(read);
  return { data: read, result };
}

describe('an answer that is too long for a client', () => {
  it('stays as it is when one of its two copies fits', () => {
    const result = { ...ok({ id: 'd', text: 'x'.repeat(MAX - 50) }) };
    expect(JSON.stringify(result).length).toBeGreaterThan(MAX);
    expect(fitResult(result, MAX)).toBe(result);
  });

  it('loses the end of its longest text, and says which one and how long it was', () => {
    const { data } = given({ id: 'd', title: 'T'.repeat(100), text: '"\n'.repeat(2000) });
    expect(data).toMatchObject({ id: 'd', title: 'T'.repeat(100), cut: { field: 'text', length: 4000 } });
    expect('"\n'.repeat(2000).startsWith(String(data.text))).toBe(true);
    expect(JSON.stringify(data).length).toBeLessThanOrEqual(MAX);
    expect(JSON.stringify(data).length).toBeGreaterThan(MAX - 10);
  });

  it('loses the last items of its longest list, also of one that is inside an object', () => {
    const steps = Array.from({ length: 200 }, (_, at) => ({ at, label: `step ${at}` }));
    const { data } = given({ id: 'd', explain: { kind: 'animation', steps } });
    const left = (data.explain as { steps: unknown[] }).steps;
    expect(data.cut).toEqual({ field: 'explain.steps', length: 200 });
    expect(left.length).toBeGreaterThan(5);
    expect(left).toEqual(steps.slice(0, left.length));
  });

  it('goes on with the next one when the longest is not enough', () => {
    const { data } = given({ a: 'a'.repeat(3000), b: 'b'.repeat(2000), c: 'c' });
    expect(data).toMatchObject({ a: '', c: 'c', cut: { field: 'a', length: 3000 }, moreCut: [{ field: 'b', length: 2000 }] });
  });

  it('leaves room for its image', () => {
    const png = Buffer.alloc(600, 1);
    const { data, result } = given({ id: 'd', warnings: Array.from({ length: 30 }, (_, i) => ({ message: `warning ${i}` })) }, png);
    const content = result.content as { type: string; data?: string }[];
    expect(content.map(({ type }) => type)).toEqual(['text', 'image']);
    expect(data.cut).toEqual({ field: 'warnings', length: 30 });
    expect(JSON.stringify(data).length + (content[1]?.data?.length ?? 0)).toBeLessThanOrEqual(MAX);
  });

  it('does not leave half of a letter', () => {
    for (const pad of ['', 'x']) expect(given({ text: pad + '😀'.repeat(2000) }).data.text).toMatch(/^x?(?:😀)+$/u);
  });

  it('is an error when nothing in it can be cut', () => {
    const { data, result } = given(Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`n${i}`, i])));
    expect(result.isError).toBe(true);
    expect(data).toMatchObject({ error: { code: 'failed' } });
  });

  it('keeps an error an error', () => {
    const problems = Array.from({ length: 100 }, (_, line) => ({ line, message: 'wrong' }));
    expect(fitResult({ ...ok({ error: { code: 'invalid_diagram', problems } }), isError: true }, MAX)).toMatchObject({ isError: true, structuredContent: { cut: { field: 'error.problems', length: 100 } } });
  });
});

it('a request over the internet gets the same data in its text and in its structured content', async () => {
  const caller = { publicUrl: 'http://oak.test', innerUrl: 'http://127.0.0.1:9', ticket: 't', app: 'Tests', scope: 'mcp' };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'validate', arguments: { text: 'flow right\na "A"\n' } } });
  const reply = await answerRemote({ headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, body }, caller, undefined);
  const { result } = JSON.parse(reply.body) as { result: { content: { text: string }[]; structuredContent: unknown } };
  expect(reply.status).toBe(200);
  expect(result.structuredContent).toMatchObject({ type: 'flow' });
  expect(JSON.parse(result.content[0]?.text ?? '')).toEqual(result.structuredContent);
});
