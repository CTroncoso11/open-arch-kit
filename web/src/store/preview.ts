import { create } from 'zustand';
import { ApiError } from '../api/client';
import { errorText, NETWORK_ERROR } from '../api/errors';
import type { Diagnostic, PreviewMeta } from '../api/schemas';
import { BigError, DrawingError, TextError, type DrawingErrorReason } from '../drawing/client';
import { drawing } from '../drawing/index';
import { useDoc } from './doc';
import { useWorkspace } from './workspace';
import { errorsOf, problemOf } from '../../../src/problems.ts';
import type { RenderedDiagram } from 'oak-format/engine/types.js';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { fourPanelTexts } from '../../../src/i18n/four-panel.ts';
import { formatTooNew } from './format-support';

/** The drawing is made in the worker: while offline the canvas keeps the last one and says when it updates. */
export const PREVIEW_OFFLINE = panelTexts().preview.offline;

const THROTTLE_MS = 60;

/** Waits between the tries after a lost file, while the server is there: nothing else would ask for the drawing again. */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

/** `offline`: the server or one of its files could not be reached. `server`: it answered with an error of its own. `newer`: the file needs a newer Oak. */
export type PreviewErrorReason = DrawingErrorReason | 'offline' | 'server' | 'newer';

function reasonOf(err: unknown): PreviewErrorReason | undefined {
  if (err instanceof DrawingError) return err.reason;
  if (errorText(err) === NETWORK_ERROR) return 'offline';
  return err instanceof ApiError && err.status >= 500 ? 'server' : undefined;
}

const isAbortError = (err: unknown): boolean => typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError';

/** The problems and what comes from them, which are always written together. */
const listsOf = (problems: Problem[], analyzed?: string): Pick<PreviewState, 'problems' | 'analyzed' | 'diagnostics'> => ({ problems, analyzed, diagnostics: errorsOf(problems) });

function problemsOf(err: unknown): Problem[] {
  if (err instanceof TextError || err instanceof BigError) return err.problems;
  return err instanceof ApiError ? err.diagnostics.map(problemOf) : [];
}

/** A text drawn in the place of the document, which stays as it is: what a change that nobody applied yet would leave. */
export interface Instead {
  text: string;
  /** Page of a pages document; undefined: the first one. */
  page: string | undefined;
}

interface PreviewState {
  /** What to draw; undefined: the document. */
  instead: Instead | undefined;
  /** `html` is the drawing of an `instead`, and not of the document. */
  isInstead: boolean;
  html: string | undefined;
  /** The text `html` is the whole drawing of; undefined for a partial one, where nothing may be measured to write it in the document. */
  source: string | undefined;
  /** The drawing of `source` as who looks sees it, for the review. */
  drawn: RenderedDiagram | undefined;
  file: string | undefined;
  /** Page of a pages document the html shows ('' for other files). */
  page: string;
  meta: PreviewMeta | undefined;
  /** All that is wrong in the last text that was read, also what does not stop the drawing. */
  problems: Problem[];
  /** The text of the places of `problems`: a fix is only for it. */
  analyzed: string | undefined;
  /** The errors of `problems`. */
  diagnostics: Diagnostic[];
  /** `html` is made without the wrong parts of the text: it is to look at, not to edit. */
  isPartial: boolean;
  /** Why `html` is not the drawing of the last text, not even in part. */
  error: string | undefined;
  errorReason: PreviewErrorReason | undefined;
  busy: boolean;
  revision: number;
  /** Draws a text in the place of the document, or the document again. What is wrong in the document stays in `problems`. */
  drawInstead: (instead: Instead | undefined) => void;
  request: (now?: boolean) => void;
  retry: () => void;
  /** Draws the open file though it is very big, now and at each change until the page is loaded again. */
  drawAnyway: () => void;
}

/** Drawings asked for at the same time: an edit made in one go does not wait for the drawing of the one before. */
const MAX_IN_FLIGHT = 3;

let timer: ReturnType<typeof setTimeout> | undefined;
const inFlight = new Set<AbortController>();
let asked = 0;
let shown = 0;
let pending = false;
let urgent = false;
let lastRun = -Infinity;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let lostInARow = 0;

export const usePreview = create<PreviewState>()((set, get) => {
  const run = async (): Promise<void> => {
    timer = undefined;
    urgent = false;
    clearTimeout(retryTimer);
    const { file, loading, ...open } = useDoc.getState();
    if (!file || loading) return;
    const { instead } = get();
    const { text, page } = instead ?? open;
    const abort = new AbortController();
    const turn = ++asked;
    inFlight.add(abort);
    pending = false;
    lastRun = Date.now();
    set({ busy: true });
    try {
      const out = await drawing.preview(file, text, page, abort.signal);
      if (useDoc.getState().file === file && turn > shown) {
        shown = turn;
        lostInARow = 0;
        const { html, meta, problems, drawn, isPartial = false } = out;
        const isInstead = instead !== undefined;
        set((s) => ({
          html,
          meta,
          isPartial,
          isInstead,
          ...(isInstead ? {} : listsOf(problems, text)),
          source: isPartial || isInstead ? undefined : text,
          drawn: isPartial || isInstead ? undefined : drawn,
          file,
          page: page ?? '',
          error: undefined,
          errorReason: undefined,
          revision: s.revision + 1,
        }));
      }
    } catch (err) {
      if (abort.signal.aborted || isAbortError(err)) return;
      if (useDoc.getState().file === file && turn > shown) {
        const tooNew = formatTooNew(text);
        const errorReason = tooNew ? 'newer' : reasonOf(err);
        set({ ...(instead ? {} : listsOf(problemsOf(err), text)), error: errorReason === 'offline' ? PREVIEW_OFFLINE : tooNew ? fourPanelTexts().format.newer : errorText(err), errorReason });
        if (errorReason === 'offline' && useWorkspace.getState().online) {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => get().request(), RETRY_MS[Math.min(lostInARow++, RETRY_MS.length - 1)]);
        }
      }
    } finally {
      inFlight.delete(abort);
      if (inFlight.size === 0) set({ busy: false });
      if (pending) get().request();
    }
  };

  return {
    instead: undefined,
    isInstead: false,
    html: undefined,
    source: undefined,
    drawn: undefined,
    file: undefined,
    page: '',
    meta: undefined,
    ...listsOf([]),
    isPartial: false,
    error: undefined,
    errorReason: undefined,
    busy: false,
    revision: 0,
    retry() {
      set({ error: undefined, ...listsOf([]), errorReason: undefined });
      get().request(true);
    },
    drawAnyway() {
      const { file } = useDoc.getState();
      if (file === undefined) return;
      drawing.drawAnyway(file);
      get().retry();
    },
    drawInstead(instead) {
      const { instead: old } = get();
      if (old?.text === instead?.text && old?.page === instead?.page) return;
      set({ instead });
      get().request(true);
    },
    /**
     * At once when the last drawing started THROTTLE_MS ago or more; otherwise once, when that time is up (or when the running
     * one ends). `now`: the next one skips the wait (the canvas held a drawing back for it).
     */
    request(now = false) {
      urgent ||= now;
      if (inFlight.size >= (urgent ? MAX_IN_FLIGHT : 1)) {
        pending = true;
        return;
      }
      if (timer !== undefined && !urgent) return;
      clearTimeout(timer);
      timer = undefined;
      const wait = urgent ? 0 : lastRun + THROTTLE_MS - Date.now();
      if (wait <= 0) void run();
      else timer = setTimeout(() => void run(), wait);
    },
  };
});

/** Who empties the canvas or says an error of its own writes only the errors: the problems follow. */
usePreview.subscribe((s, prev) => {
  if (s.diagnostics !== prev.diagnostics && s.problems === prev.problems) usePreview.setState({ problems: s.diagnostics.map(problemOf), analyzed: undefined });
  if (s.html === undefined && s.isPartial) usePreview.setState({ isPartial: false });
});

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file) {
    for (const abort of inFlight) abort.abort();
    inFlight.clear();
    lastRun = -Infinity;
    // What was wrong in the other file has no place in this one.
    usePreview.setState({ ...listsOf([]), instead: undefined });
  }
  if (s.text !== prev.text || s.file !== prev.file || s.page !== prev.page || (prev.loading && !s.loading)) usePreview.getState().request(s.steps !== prev.steps);
});

useWorkspace.subscribe((s, prev) => {
  if (s.online && !prev.online && usePreview.getState().error !== undefined) usePreview.getState().request();
});
