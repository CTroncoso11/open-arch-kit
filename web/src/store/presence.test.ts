// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { IDENTITY_KEY } from '../api/identity';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { PresencePeer } from '../api/schemas';
import { setupDom } from '../test/setup-dom';
import { useDoc } from './doc';
import { currentPlace, isHere, peersHere, usePresence } from './presence';

setupDom();

const peer = (clientId: string, over: Partial<PresencePeer> = {}): PresencePeer => ({
  clientId,
  name: clientId.toUpperCase(),
  color: '#1864ab',
  file: 'a.json',
  page: null,
  selection: [],
  cursor: null,
  at: 1,
  ...over,
});

describe('usePresence', () => {
  it('applies snapshots, updates and leaves, never listing this tab', () => {
    const { apply } = usePresence.getState();
    apply({ type: 'snapshot', peers: [peer('a'), peer(PANEL_CLIENT_ID), peer('b')] });
    expect(Object.keys(usePresence.getState().peers)).toEqual(['a', 'b']);
    apply({ type: 'update', peer: peer('a', { cursor: { x: 5, y: 6 } }) });
    apply({ type: 'update', peer: peer(PANEL_CLIENT_ID) });
    expect(usePresence.getState().peers.a?.cursor).toEqual({ x: 5, y: 6 });
    expect(PANEL_CLIENT_ID in usePresence.getState().peers).toBe(false);
    apply({ type: 'leave', clientId: 'b' });
    const before = usePresence.getState().peers;
    apply({ type: 'leave', clientId: 'nadie' });
    expect(usePresence.getState().peers).toBe(before);
    expect(Object.keys(before)).toEqual(['a']);
    usePresence.getState().reset();
    expect(usePresence.getState().peers).toEqual({});
  });

  it('counts live agent edits only (a snapshot replays none)', () => {
    const { apply } = usePresence.getState();
    apply({ type: 'snapshot', peers: [peer('agent', { agent: true })] });
    expect(usePresence.getState().agentEdits).toBe(0);
    apply({ type: 'update', peer: peer('agent', { agent: true, at: 2 }) });
    apply({ type: 'update', peer: peer('a') });
    expect(usePresence.getState().agentEdits).toBe(1);
  });

  it('renames: cleans the name, keeps it in this browser and ignores an empty one', () => {
    usePresence.getState().rename('  Ana   Pérez ');
    expect(usePresence.getState().me.name).toBe('Ana Pérez');
    expect(JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? '{}')).toMatchObject({ name: 'Ana Pérez' });
    const me = usePresence.getState().me;
    usePresence.getState().rename('   ');
    usePresence.getState().rename('Ana Pérez');
    expect(usePresence.getState().me).toBe(me);
  });

  it('rounds the cursor and skips repeats', () => {
    usePresence.getState().setCursor({ x: 1.234, y: 5.678 });
    const first = usePresence.getState().cursor;
    expect(first).toEqual({ x: 1.2, y: 5.7 });
    usePresence.getState().setCursor({ x: 1.21, y: 5.69 });
    expect(usePresence.getState().cursor).toBe(first);
    usePresence.getState().setCursor(null);
    expect(usePresence.getState().cursor).toBeNull();
  });
});

describe('isHere', () => {
  it('needs the same file and page; the agent only the file', () => {
    const place = { file: 'a.json', page: 'p1' };
    expect(isHere(peer('a', { page: 'p1' }), place)).toBe(true);
    expect(isHere(peer('a', { page: 'p2' }), place)).toBe(false);
    expect(isHere(peer('a', { file: 'b.json', page: 'p1' }), place)).toBe(false);
    expect(isHere(peer('agent', { agent: true }), place)).toBe(true);
    expect(isHere(peer('a', { file: null }), { file: null, page: null })).toBe(false);
  });

  it('peersHere filters by the open file', () => {
    useDoc.setState({ file: 'a.json', text: '{"type":"flow","nodes":[],"edges":[]}' });
    expect(currentPlace()).toEqual({ file: 'a.json', page: null });
    expect(peersHere({ a: peer('a'), b: peer('b', { file: 'b.json' }) }).map((p) => p.clientId)).toEqual(['a']);
  });
});
