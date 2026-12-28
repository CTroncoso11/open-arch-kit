// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PANEL_CLIENT_ID } from '../api/panel';
import { PanelReportSchema } from '../api/schemas';
import { useCanvas } from '../store/canvas';
import { useDoc } from '../store/doc';
import { useSelection } from '../store/selection';
import { useWorkspace } from '../store/workspace';
import { useMode } from '../sync/mode';
import { setupDom, stubFetch, type FetchCall } from '../test/setup-dom';
import { PANEL_REPORT_MS, usePanelReport } from './usePanelReport';

setupDom();

const reports = (calls: FetchCall[]) => calls.filter((c) => c.url === '/api/panel' && c.method === 'PUT').map((c) => PanelReportSchema.parse(c.body));

describe('usePanelReport', () => {
  it('sends nothing until the mode is known, and nothing in the cloud', async () => {
    vi.useFakeTimers();
    try {
      const calls = stubFetch(() => new Response('{"ok":true}'));
      useMode.setState({ mode: undefined });
      const { unmount } = renderHook(() => usePanelReport());
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      act(() => useMode.setState({ mode: 'cloud' }));
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      expect(reports(calls)).toEqual([]);
      act(() => useMode.setState({ mode: 'files' }));
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      expect(reports(calls)).toHaveLength(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports file, selection, zoom and dirty state, debounced and once per change', async () => {
    vi.useFakeTimers();
    try {
      const calls = stubFetch(() => new Response('{"ok":true}'));
      useMode.setState({ mode: 'files' });
      useDoc.setState({ file: 'flow.json', text: '{"type":"flow","nodes":[],"edges":[]}', saveState: 'saved' });
      const { unmount } = renderHook(() => usePanelReport());
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      expect(reports(calls)).toEqual([
        { clientId: PANEL_CLIENT_ID, file: 'flow.json', selection: [], viewport: { zoom: 1, width: window.innerWidth, height: window.innerHeight }, dirty: false, page: null },
      ]);

      act(() => {
        useSelection.getState().select({ kind: 'node', ids: ['a'] });
        useSelection.getState().select({ kind: 'edge', index: 1 });
        useCanvas.getState().setZoom(2);
        useDoc.setState({ saveState: 'dirty' });
      });
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS - 1));
      expect(reports(calls)).toHaveLength(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(reports(calls)[1]).toMatchObject({ selection: ['edges.1'], viewport: { zoom: 2 }, dirty: true });

      act(() => useSelection.getState().select({ kind: 'edge', index: 1 }));
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      expect(reports(calls)).toHaveLength(2);

      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(reports(calls)).toHaveLength(3);

      act(() => useWorkspace.setState({ online: true }));
      expect(reports(calls)).toHaveLength(4);

      unmount();
      act(() => useSelection.getState().clear());
      await act(() => vi.advanceTimersByTimeAsync(PANEL_REPORT_MS));
      expect(reports(calls)).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
