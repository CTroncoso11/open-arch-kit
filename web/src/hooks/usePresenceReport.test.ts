// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PANEL_CLIENT_ID } from '../api/panel';
import { PresencePeerSchema, type PresenceBody } from '../api/schemas';
import { useDoc } from '../store/doc';
import { usePresence } from '../store/presence';
import { useSelection } from '../store/selection';
import { useWorkspace } from '../store/workspace';
import { useMode } from '../sync/mode';
import { setupDom, stubFetch, type FetchCall } from '../test/setup-dom';
import { throttle } from './throttle';
import { PRESENCE_THROTTLE_MS, usePresenceReport } from './usePresenceReport';

setupDom();

const BodySchema = PresencePeerSchema.omit({ at: true, agent: true });
const sent = (calls: FetchCall[]): PresenceBody[] => calls.filter((c) => c.url === '/api/presence').map((c) => BodySchema.parse(c.body));

describe('throttle', () => {
  it('runs at once, then once per interval with the calls in between collapsed into a trailing run', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const t = throttle(fn, 60);
      t();
      expect(fn).toHaveBeenCalledTimes(1);
      t();
      t();
      vi.advanceTimersByTime(59);
      expect(fn).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(200);
      t();
      expect(fn).toHaveBeenCalledTimes(3);
      t();
      t.cancel();
      vi.advanceTimersByTime(200);
      expect(fn).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('usePresenceReport', () => {
  it('sends identity, place, selection and cursor; throttled, only on change, again after a reconnect', async () => {
    vi.useFakeTimers();
    try {
      const calls = stubFetch(() => new Response('{"ok":true}'));
      useMode.setState({ mode: 'files' });
      useDoc.setState({ file: 'flow.json', text: '{"type":"flow","nodes":[],"edges":[]}' });
      usePresence.setState({ me: { name: 'Ana', color: '#1864ab' } });
      const { unmount } = renderHook(() => usePresenceReport());
      expect(sent(calls)).toEqual([{ clientId: PANEL_CLIENT_ID, name: 'Ana', color: '#1864ab', file: 'flow.json', page: null, selection: [], cursor: null }]);

      act(() => {
        for (let i = 1; i <= 5; i++) usePresence.getState().setCursor({ x: i, y: i });
      });
      expect(sent(calls)).toHaveLength(1);
      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      expect(sent(calls)).toHaveLength(2);
      expect(sent(calls)[1]?.cursor).toEqual({ x: 5, y: 5 });

      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(sent(calls)).toHaveLength(2);

      act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
      expect(sent(calls)[2]?.selection).toEqual(['a']);

      act(() => usePresence.getState().rename('Bea'));
      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      expect(sent(calls)[3]?.name).toBe('Bea');

      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      act(() => useWorkspace.setState({ online: true }));
      expect(sent(calls)).toHaveLength(5);
      expect(sent(calls)[4]).toEqual(sent(calls)[3]);

      unmount();
      act(() => usePresence.getState().setCursor({ x: 9, y: 9 }));
      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      expect(sent(calls)).toHaveLength(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends nothing while the mode is unknown, and nothing to the file server in collaborative mode', async () => {
    vi.useFakeTimers();
    try {
      const calls = stubFetch(() => new Response('{"ok":true}'));
      useMode.setState({ mode: undefined });
      const { unmount } = renderHook(() => usePresenceReport());
      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      expect(sent(calls)).toEqual([]);

      act(() => useMode.setState({ mode: 'cloud' }));
      await act(() => vi.advanceTimersByTimeAsync(PRESENCE_THROTTLE_MS));
      expect(sent(calls)).toEqual([]);
      unmount();
    } finally {
      useMode.setState({ mode: undefined });
      vi.useRealTimers();
    }
  });
});
