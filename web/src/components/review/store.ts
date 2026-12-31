import { create } from 'zustand';
import type { FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import type { FinishedDrawing } from 'oak-format/engine/visual-lint/lint.js';
import type { Finding, Report } from 'oak-format/engine/visual-lint/types.js';
import { activePage, isPagesDoc } from 'oak-format/engine/model/pages.js';
import { reviewTexts } from '../../../../src/i18n/review-panel.ts';
import { errorText } from '../../api/errors';
import type { Reviewed } from '../../drawing/protocol';
import { reviewer } from '../../drawing/reviewer';
import { codecFor, formatOf } from '../../spec/codec';
import { currentFileDoc, currentView, diagramLocked, useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useUi } from '../../store/ui';

/** What a look was of. */
interface Place extends Reviewed {
  file: string;
}

/** A change that nobody applied yet. */
export interface Proposal {
  of: Place;
  /** The finding it is for; undefined: all of them. */
  key: string | undefined;
  /** The lines placed by hand can change too: only a person asks for it, and for one finding. */
  withManual: boolean;
  /** The diagram changed after the person saw another one, so this has to be looked at again. */
  isAgain: boolean;
  status: 'searching' | 'ready' | 'error';
  result?: FixResult;
}

interface ReviewState {
  open: boolean;
  /** `none`: nothing was looked at yet, or this cannot be looked at. */
  status: 'none' | 'checking' | 'ready' | 'error';
  report: Report | undefined;
  /** What `report` says is of a text that changed: it is only to have something to read meanwhile. */
  isStale: boolean;
  error: string | undefined;
  /** The finding that stands out on the canvas. */
  focus: string | undefined;
  proposal: Proposal | undefined;
  setOpen: (open: boolean) => void;
  setFocus: (key: string | undefined) => void;
  /** Looks at the drawing now. */
  run: () => Promise<void>;
  /** Looks for a fix and shows it; nothing changes. */
  propose: (key?: string, more?: { withManual?: boolean; isAgain?: boolean }) => Promise<void>;
  /** Writes the fix as one step, or looks for it again when the diagram is another one. */
  apply: () => Promise<void>;
  dismiss: () => void;
}

/** The text that the changes are written in: in a shared document, the one that everybody writes. */
const textNow = (): string => {
  const { code, text } = useDoc.getState();
  return code ?? text;
};

/** What can be looked at now: only what this session can change, and not a page that is another file. */
function placeNow(): Place | undefined {
  const s = useDoc.getState();
  const { file } = s;
  const format = file === undefined ? undefined : formatOf(file);
  if (file === undefined || s.loading || diagramLocked(s) || !codecFor(file).editable || (format !== 'oak' && format !== 'json') || currentView()?.kind === 'file') return undefined;
  const doc = currentFileDoc();
  const page = doc && isPagesDoc(doc) ? activePage(doc, s.page)?.id : undefined;
  return { file, format, text: textNow(), ...(page === undefined ? {} : { page }) };
}

const isSame = (a: Place | undefined, b: Place | undefined): boolean => a?.file === b?.file && a?.page === b?.page && a?.text === b?.text;
const reviewedOf = ({ file: _file, ...rest }: Place): Reviewed => rest;

/** The drawing on the canvas, when it is the one of this place. */
function drawnOf({ file, text, page }: Place): FinishedDrawing | undefined {
  const { drawn, source, file: ofFile, page: ofPage } = usePreview.getState();
  if (!drawn || source !== text || ofFile !== file || ofPage !== (useDoc.getState().page ?? '')) return undefined;
  return { text, ...(page === undefined ? {} : { page }), rendered: drawn };
}

const NOTHING = { status: 'none', report: undefined, isStale: false, error: undefined, focus: undefined } as const;

let seen: Place | undefined;
let looking: AbortController | undefined;
let searching: AbortController | undefined;

/** The visual review of the open drawing, in the right column; `side-panels.ts` closes the other panels. */
export const useReview = create<ReviewState>()((set, get) => ({
  open: false,
  ...NOTHING,
  proposal: undefined,
  setOpen: (open) => {
    if (!open) get().dismiss();
    set(open ? { open } : { open, focus: undefined });
  },
  setFocus: (focus) => set({ focus }),

  async run() {
    looking?.abort();
    const place = placeNow();
    if (!place) {
      seen = undefined;
      return set(NOTHING);
    }
    const mine = new AbortController();
    looking = mine;
    set({ status: 'checking', error: undefined });
    try {
      const drawn = drawnOf(place);
      const report = await reviewer.review({ ...reviewedOf(place), ...(drawn ? { drawn } : {}) }, mine.signal);
      // A look at a text that changed says nothing of this one: who changed it asked for another.
      if (mine.signal.aborted || !isSame(place, placeNow())) return;
      seen = place;
      set(({ focus }) => ({ status: 'ready', report, isStale: false, focus: report.findings.some(({ key }) => key === focus) ? focus : undefined }));
    } catch (err) {
      if (!mine.signal.aborted) set({ status: 'error', error: errorText(err) });
    }
  },

  async propose(key, { withManual = false, isAgain = false } = {}) {
    searching?.abort();
    const of = placeNow();
    if (!of) return set({ proposal: undefined });
    const mine = new AbortController();
    searching = mine;
    const proposal: Proposal = { of, key, withManual, isAgain, status: 'searching' };
    set({ proposal });
    try {
      const result = await reviewer.fix({ ...reviewedOf(of), ...(key === undefined ? {} : { findings: [key] }), ...(withManual ? { withManual } : {}) }, mine.signal);
      if (mine.signal.aborted) return;
      // With nothing to apply, what it says of a diagram that changed is of no use.
      const isGone = !result.patch && !isSame(of, placeNow());
      set({ proposal: isGone ? undefined : { ...proposal, status: 'ready', result } });
    } catch {
      if (!mine.signal.aborted) set({ proposal: { ...proposal, status: 'error' } });
    }
  },

  async apply() {
    const { proposal } = get();
    const result = proposal?.result;
    if (!proposal || !result?.patch) return;
    if (!isSame(proposal.of, placeNow())) return get().propose(proposal.key, { withManual: proposal.withManual, isAgain: true });
    useDoc.getState().setText(result.text, 'push');
    if (textNow() !== result.text) return;
    set({ proposal: undefined });
    useUi.getState().notify(reviewTexts().proposal.applied, 'good');
    const place = placeNow();
    if (!place) return;
    // The search looked at this text already.
    looking?.abort();
    seen = place;
    set({ status: 'ready', report: result.after, isStale: false, focus: undefined });
  },

  dismiss() {
    searching?.abort();
    if (get().proposal) set({ proposal: undefined });
  },
}));

/** What the report says that is still to be put right. */
export const activeFindings = (report: Report | undefined): Finding[] => report?.findings.filter(({ suppressed }) => !suppressed) ?? [];

/** What it is of, to read. */
export const namesOf = ({ subject }: Finding): string => subject.map((name) => (name === 'drawing' ? reviewTexts().drawing : name)).join(' · ');

/** After the last change, before looking: long enough for who types or drags one thing after another. */
const SETTLE_MS = 700;

const whenIdle = (work: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(work, { timeout: 2000 });
  else setTimeout(work, 0);
};

/** Looks at the drawing by itself each time that it changes and settles. */
export function watchReview(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isOver = false;
  const look = (): void => {
    if (isOver || timer !== undefined) return;
    if (usePreview.getState().busy) return settle();
    const { status, isStale } = useReview.getState();
    if (status === 'ready' && !isStale && isSame(seen, placeNow())) return;
    void useReview.getState().run();
  };
  const settle = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      whenIdle(look);
    }, SETTLE_MS);
  };
  const offDoc = useDoc.subscribe((s, prev) => {
    const isElsewhere = s.file !== prev.file || s.page !== prev.page || diagramLocked(s) !== diagramLocked(prev);
    if (!isElsewhere && s.text === prev.text && s.code === prev.code && s.loading === prev.loading) return;
    looking?.abort();
    if (isElsewhere) {
      seen = undefined;
      useReview.getState().dismiss();
      useReview.setState(NOTHING);
    } else {
      const { status, report, proposal, dismiss } = useReview.getState();
      if (proposal?.result && !proposal.result.patch) dismiss();
      useReview.setState({ isStale: true, ...(status === 'checking' ? { status: report ? 'ready' : 'none' } : {}) });
    }
    settle();
  });
  // The drawing of a change comes a little after it.
  const offDrawing = usePreview.subscribe((s, prev) => {
    if (s.revision !== prev.revision && timer !== undefined) settle();
  });
  settle();
  return () => {
    isOver = true;
    clearTimeout(timer);
    looking?.abort();
    offDoc();
    offDrawing();
  };
}
