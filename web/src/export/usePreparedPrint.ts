import { useEffect, useRef, useState } from 'react';
import type { ExportOptions } from '../../../src/export-options.ts';
import { errorText } from '../api/errors';
import { drawing } from '../drawing/index';
import { preparePrint, type PreparedPrint } from './local/print';

export interface SheetPrintRequest {
  file: string | undefined;
  text: string;
  page: string | undefined;
  options: ExportOptions;
}

export interface PreparedSheetPrint {
  ready: boolean;
  print(): void;
  error: string | undefined;
}

interface PrintState {
  closed: boolean;
  printed: boolean;
  prepared?: PreparedPrint;
}

/** Prepares the print sheet while the menu is open so that print() runs in the click; disposes it if the menu closes unprinted. */
export function usePreparedPrint(enabled: boolean, request: SheetPrintRequest): PreparedSheetPrint {
  const stateRef = useRef<PrintState | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const { file, text, page } = request;
  const theme = request.options.theme;
  const background = request.options.background;
  const scale = request.options.scale;
  const motion = request.options.motion;

  useEffect(() => {
    setReady(false);
    setError(undefined);
    if (!enabled || !file) {
      stateRef.current = undefined;
      return;
    }
    const abort = new AbortController();
    const state: PrintState = { closed: false, printed: false };
    stateRef.current = state;
    void (async () => {
      try {
        const result = await drawing.sheet(
          {
            file,
            text,
            ...(page === undefined ? {} : { page }),
            format: 'pdf',
            options: request.options,
          },
          abort.signal,
        );
        if (state.closed || abort.signal.aborted) return;
        const prepared = await preparePrint(result.html, abort.signal);
        if (state.closed || abort.signal.aborted) {
          prepared.dispose();
          return;
        }
        state.prepared = prepared;
        setReady(true);
      } catch (err) {
        if (state.closed || abort.signal.aborted) return;
        setError(errorText(err));
      }
    })();
    return () => {
      state.closed = true;
      abort.abort();
      if (!state.printed) state.prepared?.dispose();
      state.prepared = undefined;
      if (stateRef.current === state) stateRef.current = undefined;
    };
  }, [enabled, file, text, page, theme, background, scale, motion]);

  return {
    ready,
    error,
    print() {
      const state = stateRef.current;
      if (!state || state.closed || state.printed || !state.prepared) return;
      try {
        state.prepared.print();
        state.printed = true;
      } catch (err) {
        state.prepared = undefined;
        setReady(false);
        throw err;
      }
    },
  };
}
