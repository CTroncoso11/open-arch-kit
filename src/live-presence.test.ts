import { describe, expect, it, vi } from 'vitest';
import { AGENT_PRESENCE, PresenceBodySchema, PresenceHub, presenceMessage, type PresenceBody, type PresenceEvent } from './live-presence.js';

const body = (over: Partial<PresenceBody> & { clientId: string }): PresenceBody =>
  PresenceBodySchema.parse({ name: 'Ana', color: '#1864ab', file: 'flow.json', selection: [], cursor: { x: 10, y: 20 }, ...over });

function hub(staleMs = 1000): { hub: PresenceHub; events: PresenceEvent[]; tick: (ms: number) => void } {
  let now = 0;
  const events: PresenceEvent[] = [];
  const h = new PresenceHub(
    (payload) => {
      expect(payload).toMatch(/^event: presence\ndata: .+\n\n$/);
      events.push(JSON.parse(payload.slice(payload.indexOf('data: ') + 6)));
    },
    { now: () => now, staleMs },
  );
  return { hub: h, events, tick: (ms) => void (now += ms) };
}

describe('PresenceBodySchema', () => {
  it('defaults page and trims the name', () => {
    expect(body({ clientId: 'a', name: '  Ana  ' })).toMatchObject({ name: 'Ana', page: null });
  });

  it.each([
    ['a long name', { name: 'x'.repeat(41) }],
    ['an empty name', { name: '   ' }],
    ['a bad color', { color: 'red' }],
    ['too many selected elements', { selection: Array.from({ length: 201 }, (_, i) => `n${i}`) }],
    ['the reserved agent id', { clientId: AGENT_PRESENCE.clientId }],
    ['a non-finite cursor', { cursor: { x: 'a', y: 1 } }],
  ])('rejects %s', (_label, over) => {
    expect(PresenceBodySchema.safeParse({ clientId: 'a', name: 'Ana', color: '#1864ab', file: null, selection: [], cursor: null, ...over }).success).toBe(false);
  });
});

describe('PresenceHub', () => {
  it('broadcasts joins and updates, and keeps the last state per client', () => {
    const { hub: h, events, tick } = hub();
    h.update(body({ clientId: 'a' }));
    tick(50);
    h.update(body({ clientId: 'a', cursor: { x: 30, y: 40 }, selection: ['n1'] }));
    h.update(body({ clientId: 'b', name: 'Bea', cursor: null }));
    expect(events.map((e) => e.type)).toEqual(['update', 'update', 'update']);
    expect(h.list()).toEqual([
      expect.objectContaining({ clientId: 'a', cursor: { x: 30, y: 40 }, selection: ['n1'], at: 50 }),
      expect.objectContaining({ clientId: 'b', name: 'Bea', cursor: null }),
    ]);
  });

  it('gives a new stream a snapshot of who is present, and nothing when nobody is', () => {
    const { hub: h } = hub();
    expect(h.snapshot()).toBeUndefined();
    const peer = h.update(body({ clientId: 'a' }));
    expect(h.snapshot()).toBe(presenceMessage({ type: 'snapshot', peers: [peer] }));
  });

  it('broadcasts a leave when the last stream of a client closes', () => {
    const { hub: h, events } = hub();
    h.connect('a');
    h.connect('a');
    h.update(body({ clientId: 'a' }));
    h.disconnect('a');
    expect(h.list()).toHaveLength(1);
    h.disconnect('a');
    expect(h.list()).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'leave', clientId: 'a' });
    h.leave('a');
    expect(events).toHaveLength(2);
  });

  it('drops stale states of clients without an open stream', () => {
    const { hub: h, events, tick } = hub(1000);
    h.connect('live');
    h.update(body({ clientId: 'live' }));
    h.update(body({ clientId: 'gone' }));
    tick(600);
    h.update(body({ clientId: 'fresh' }));
    tick(600);
    h.sweep();
    expect(h.list().map((s) => s.clientId)).toEqual(['live', 'fresh']);
    expect(events.at(-1)).toEqual({ type: 'leave', clientId: 'gone' });
  });

  it('shows the agent on the file it edited, with the touched elements as its selection', () => {
    const { hub: h, events, tick } = hub(1000);
    tick(5);
    const agent = h.agentEdit('flow.json', ['recv', 'edges.2']);
    expect(agent).toEqual({ ...AGENT_PRESENCE, file: 'flow.json', page: null, selection: ['recv', 'edges.2'], cursor: null, at: 5, agent: true });
    expect(events).toEqual([{ type: 'update', peer: agent }]);
    tick(1001);
    h.sweep();
    expect(h.list()).toEqual([]);
  });
});

describe('agentEdit with a page and a cursor', () => {
  it('carries them to the peer', () => {
    const { hub: h } = hub(1000);
    const agent = h.agentEdit('flow.json', { page: 'p2', selection: ['recv'], cursor: { x: 12, y: 34 } });
    expect(agent).toMatchObject({ clientId: 'agent', file: 'flow.json', page: 'p2', selection: ['recv'], cursor: { x: 12, y: 34 }, agent: true });
  });

  it('names the agent after OAK_AGENT_NAME when set', () => {
    vi.stubEnv('OAK_AGENT_NAME', 'Revisor');
    expect(AGENT_PRESENCE.name).toBe('Revisor');
    vi.unstubAllEnvs();
  });
});

