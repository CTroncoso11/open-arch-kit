import { useEffect } from 'react';
import { api } from '../api/client';
import { PANEL_CLIENT_ID, selectionRefs } from '../api/panel';
import type { PanelReport } from '../api/schemas';
import { useCanvas } from '../store/canvas';
import { currentDoc, useDoc } from '../store/doc';
import { currentPlace, type Place } from '../store/presence';
import { useSelection } from '../store/selection';
import { useWorkspace } from '../store/workspace';
import { useMode } from '../sync/mode';

export const PANEL_REPORT_MS = 150;
/** The server takes no longer list. */
const MAX_SELECTION = 1000;

/** Open file, active page and selection refs: shared by the panel report and the presence channel. */
export function panelPlace(): Place & { selection: string[] } {
  return { ...currentPlace(), selection: selectionRefs(useSelection.getState().selection, currentDoc()) };
}

export function panelReport(): PanelReport {
  const { file, page, selection } = panelPlace();
  return {
    clientId: PANEL_CLIENT_ID,
    file,
    selection: selection.slice(0, MAX_SELECTION),
    viewport: { zoom: useCanvas.getState().zoom, width: window.innerWidth, height: window.innerHeight },
    dirty: useDoc.getState().saveState !== 'saved',
    page,
  };
}

/** Keeps the file server told what this tab shows (file, selection, zoom): debounced on change, at once on focus and on reconnect. Only the file server has this route, so nothing is sent until the mode is known. */
export function usePanelReport(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = '';
    const send = (force: boolean): void => {
      clearTimeout(timer);
      if (useMode.getState().mode !== 'files') return;
      const report = panelReport();
      const key = JSON.stringify(report);
      if (!force && key === last) return;
      last = key;
      api.reportPanel(report).catch(() => {
        last = '';
      });
    };
    const schedule = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => send(false), PANEL_REPORT_MS);
    };
    const now = (): void => send(true);
    const stops = [
      useDoc.subscribe((s, prev) => {
        if (s.file !== prev.file || s.saveState !== prev.saveState || s.page !== prev.page) schedule();
      }),
      useSelection.subscribe(schedule),
      useMode.subscribe(schedule),
      useCanvas.subscribe((s, prev) => {
        if (s.zoom !== prev.zoom) schedule();
      }),
      useWorkspace.subscribe((s, prev) => {
        if (s.online && !prev.online) now();
      }),
    ];
    window.addEventListener('focus', now);
    schedule();
    return () => {
      clearTimeout(timer);
      for (const stop of stops) stop();
      window.removeEventListener('focus', now);
    };
  }, []);
}
