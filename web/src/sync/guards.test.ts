// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import { useAgentView } from '../hooks/useAgentView';
import { PANEL_REPORT_MS, usePanelReport } from '../hooks/usePanelReport';
import { readCursorMessage } from '../../../src/cursors.ts';
import { PRESENCE_THROTTLE_MS, usePresenceReport } from '../hooks/usePresenceReport';
import { usePresence } from '../store/presence';
import { useWorkspace } from '../store/workspace';
import { FakeEventSource } from '../test/fake-event-source';
import { panelDataUrl, resetPanelDataCache } from '../api/client';
import { EMPTY_VOCAB, json, notFound, setupDom, stubFetch, type FetchCall } from '../test/setup-dom';
import { useMode } from './mode';
import { closeCloudDoc, configureSync, openCloudDoc } from './session';
import { forgetCloudUser } from './user';

setupDom();

let calls: FetchCall[];
let awareness: Awareness | undefined;

let sent: Uint8Array[] = [];

beforeEach(() => {
  sent = [];
  resetPanelDataCache();
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  forgetCloudUser();
  calls = stubFetch((call) => {
    if (call.url === '/api/cloud/me') return json({ id: 'u1', name: 'Ana', kind: 'local' });
    if (call.url === panelDataUrl('vocab/es.json')) return json(EMPTY_VOCAB);
    return notFound();
  });
  configureSync({
    wsBase: () => 'ws://test',
    persistence: () => ({ destroy: () => undefined }),
    provider: (_url, _room, doc) => {
      awareness = new Awareness(doc);
      return { awareness, send: (message) => sent.push(message), connect: () => undefined, disconnect: () => undefined, destroy: () => awareness?.destroy() };
    },
  });
  useMode.setState({ mode: 'cloud' });
});

afterEach(() => {
  closeCloudDoc();
  useMode.setState({ mode: undefined });
  vi.useRealTimers();
});

const legacy = (): string[] => calls.map((c) => c.url).filter((url) => url !== '/api/cloud/me' && url !== panelDataUrl('vocab/es.json'));

describe('collaborative mode skips the file server', () => {
  it('workspace.start opens no event stream and lists no files', async () => {
    const stop = useWorkspace.getState().start();
    await useWorkspace.getState().refresh();
    useWorkspace.getState().select('d1.json');
    expect(FakeEventSource.instances).toEqual([]);
    expect(legacy()).toEqual([]);
    expect(useWorkspace.getState().current).toBe('d1.json');
    stop();
  });

  it('workspace.start stops the file stream when the mode turns collaborative later', () => {
    useMode.setState({ mode: undefined });
    const stop = useWorkspace.getState().start();
    expect(FakeEventSource.last?.closed).toBe(false);
    useMode.setState({ mode: 'local' });
    expect(FakeEventSource.last?.closed).toBe(true);
    stop();
  });

  it('presence goes to awareness, and the pointer to its own channel, instead of POST /api/presence', async () => {
    await openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'edit' });
    vi.useFakeTimers();
    renderHook(() => usePresenceReport());
    sent = [];
    act(() => usePresence.getState().setCursor({ x: 5, y: 6 }));
    act(() => vi.advanceTimersByTime(PRESENCE_THROTTLE_MS));
    await act(async () => Promise.resolve());
    expect(awareness?.getLocalState()).toMatchObject({ user: { id: 'u1', name: 'Ana' } });
    expect(awareness?.getLocalState()).not.toHaveProperty('cursor');
    expect(sent.map((m) => readCursorMessage(m.subarray(1)))).toMatchObject([{ kind: 'point', sample: { client: awareness?.clientID, state: 'move', x: 5, y: 6 } }, { kind: 'point', sample: { state: 'rest', x: 5, y: 6 } }]);
    expect(legacy()).toEqual([]);
  });

  it('no panel report and no agent view listener', async () => {
    vi.useFakeTimers();
    renderHook(() => {
      usePanelReport();
      useAgentView();
    });
    act(() => vi.advanceTimersByTime(PANEL_REPORT_MS * 2));
    window.dispatchEvent(new Event('focus'));
    await act(async () => Promise.resolve());
    expect(legacy()).toEqual([]);
  });
});
