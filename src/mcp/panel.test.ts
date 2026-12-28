import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelRefusal } from './panel-refusal.js';
import { panelCall, session } from './panel.js';

const lost = (code: string): TypeError => new TypeError('fetch failed', { cause: Object.assign(new Error(`${code} 127.0.0.1`), { code }) });

/** A panel that answers with these, in order; the last one again and again. */
function panel(...answers: (Error | (() => Response))[]): { calls: (string | undefined)[] } {
  const calls: (string | undefined)[] = [];
  vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
    const answer = answers[Math.min(calls.length, answers.length - 1)];
    calls.push(init.method);
    return answer instanceof Error || answer === undefined ? Promise.reject(answer) : Promise.resolve(answer());
  });
  return { calls };
}

const said = (): Response => new Response('hola', { headers: { 'x-oak-shot': 'a' } });

/** Lets the waits between tries go by. */
async function outcome(asked: Promise<Response>): Promise<Response | Error> {
  const answer = asked.catch((err: Error) => err);
  await vi.runAllTimersAsync();
  return answer;
}

describe('a call to the live panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('OAK_SERVER_URL', '');
    session.live = { url: 'http://127.0.0.1:1/', lanUrls: [], dir: '.', close: () => Promise.resolve() };
  });
  afterEach(() => {
    session.live = undefined;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('gives the answer whole, with its headers', async () => {
    panel(said);
    const res = await outcome(panelCall('api/source'));
    if (res instanceof Error) throw res;
    expect([await res.text(), res.headers.get('x-oak-shot')]).toEqual(['hola', 'a']);
  });

  it('reads again after a lost connection', async () => {
    const { calls } = panel(lost('ECONNRESET'), said);
    expect(await outcome(panelCall('api/source'))).toMatchObject({ status: 200 });
    expect(calls).toHaveLength(2);
  });

  it('sends a change again only when the panel never got it', async () => {
    const unsure = panel(lost('ECONNRESET'), said);
    expect(await outcome(panelCall('api/agent/edit', {}))).toMatchObject({ message: expect.stringContaining('ECONNRESET') as string });
    expect(unsure.calls).toEqual(['POST']);
    const neverSent = panel(lost('ECONNREFUSED'), said);
    expect(await outcome(panelCall('api/agent/edit', {}))).toMatchObject({ status: 200 });
    expect(neverSent.calls).toEqual(['POST', 'POST']);
  });

  it('does not repeat what the panel refuses', async () => {
    const { calls } = panel(() => Response.json({ error: 'No existe.', errors: [] }, { status: 404 }));
    const refused = await outcome(panelCall('api/source'));
    expect(refused).toBeInstanceOf(PanelRefusal);
    expect(refused).toMatchObject({ message: 'No existe.' });
    expect(calls).toHaveLength(1);
  });

  it('gives up on a panel that says nothing', async () => {
    let gone: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      gone = init.signal;
      return new Promise<Response>(() => undefined);
    });
    expect(await outcome(panelCall('api/source'))).toMatchObject({ message: expect.stringContaining('no respondió') as string });
    expect(gone?.aborted).toBe(true);
  });
});
