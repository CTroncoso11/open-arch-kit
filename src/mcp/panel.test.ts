import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelRefusal } from './panel-refusal.js';
import type { PanelState } from '../canvas.js';
import { panelCall, panelData, session } from './panel.js';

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
    expect(await outcome(panelCall('api/source'))).toMatchObject({ message: expect.stringContaining('did not answer') as string });
    expect(gone?.aborted).toBe(true);
  });
});

describe('what the person sees in the panel', () => {
  const PANEL = { clientId: 'c', file: 'a.oak', page: 'p1', selection: ['api', 'gone'], viewport: { zoom: 1.256 }, dirty: true, at: '2026-01-01T00:00:00Z' };
  const comment = { id: 'q', x: 1.4, y: 2, text: 'Hi', resolved: false, replies: [{ by: 'Ana', text: 'Yes' }] };
  const STATE: PanelState = {
    url: 'http://127.0.0.1:1/',
    dir: '/d',
    pid: 1,
    panels: 1,
    panel: PANEL,
    files: [{ path: 'a.oak', kind: 'flow', format: 'oak', title: 'A', valid: false }],
    elements: [{ id: 'api', element: { id: 'api' } }, { id: 'gone', element: null }],
    comments: [{ path: 'comments.0', comment }],
  };

  it('is the open file, its page, what is selected, its comments and the files', () => {
    expect(panelData(STATE)).toEqual({
      url: 'http://127.0.0.1:1/',
      dir: '/d',
      file: 'a.oak',
      unsaved: true,
      page: 'p1',
      zoom: 1.26,
      selection: [{ id: 'api', element: { id: 'api' } }, { id: 'gone', missing: true }],
      comments: [{ id: 'q', x: 1, y: 2, resolved: false, text: 'Hi', replies: [{ by: 'Ana', text: 'Yes' }] }],
      files: [{ file: 'a.oak', kind: 'flow', format: 'oak', valid: false }],
    });
  });

  it('has no file when none is open, and keeps the problem of one that cannot be read', () => {
    const empty = panelData({ ...STATE, panel: { ...PANEL, file: null, page: null, selection: [], dirty: false, viewport: {} }, elements: [] });
    expect(Object.keys(empty).sort()).toEqual(['dir', 'files', 'selection', 'url']);
    expect(panelData({ ...STATE, elements: [], problem: 'L1' })).toMatchObject({ problem: 'L1', selection: [{ id: 'api' }, { id: 'gone' }] });
  });

  it('is an error when no tab has it open', () => {
    expect(() => panelData({ ...STATE, panel: null })).toThrow(/no tab has it open.*live_preview/);
  });
});
