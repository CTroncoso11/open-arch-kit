import { create } from 'zustand';
import { activePage, isPagesDoc } from 'oak-format/engine/model/pages.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { errorText } from '../../api/errors';
import { useAssist, type AssistEntry } from '../../store/assist';
import { pageChange, proposalOf, type PageChange } from '../../store/assist-proposal';
import { currentFileDoc, useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { layoutOf, useUi } from '../../store/ui';
import { echoDone } from '../canvas/echo';
import { usePlayer } from '../canvas/player/store';
import { activeCanvas } from '../canvas/registry';
import { compareSides, stopComparison, useVersionDiff } from '../canvas/version-diff';
import type { AssistResult } from '../../../../src/assist/ask.ts';
import { assistApplyTexts } from '../../../../src/i18n/assist-apply.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/* What a proposal leaves, seen on the canvas before anybody applies it: the document stays as it is until then. */

export type ViewSide = 'before' | 'after';

export interface ProposalView {
  /** Of the entry of the assistant. */
  id: number;
  side: ViewSide;
  /** Page of a pages document. */
  page: string | undefined;
  /** What the document would say, with what changed in it since the proposal was made. */
  text: string;
  /** False when the document changed and the proposal does not go in it any more: `text` is what it was before that. */
  fits: boolean;
  change: PageChange;
  /** Its animation plays over the canvas. */
  isPlaying: boolean;
}

export const useProposalView = create<{ view: ProposalView | undefined }>()(() => ({ view: undefined }));

type ReadyEntry = AssistEntry & { result: AssistResult };

/** The page the person was in, when the view went to another one. */
let home: { page: string | undefined; left: string } | undefined;
let isMovingPage = false;
/** The assistant covers part of the drawing, and all of it on a phone: it went away for the view. */
let isPanelAway = false;
let stops: (() => void)[] = [];
let asked = 0;
let isFitting = false;
let lastSeen: number | undefined;

const viewNow = (): ProposalView | undefined => useProposalView.getState().view;

function readyEntry(id: number): ReadyEntry | undefined {
  const entry = useAssist.getState().history.find((e) => e.id === id);
  const { result } = entry ?? {};
  return entry && result?.changed && result.errors.length === 0 && entry.status === 'ready' && entry.file === useDoc.getState().file ? { ...entry, result } : undefined;
}

/** What the document would say; undefined when the proposal does not go in what it says now. */
async function resultOn({ file, before, result }: ReadyEntry, current: string): Promise<string | undefined> {
  if (current === before) return result.text;
  const { mergeTexts, canBeDrawn } = await import('../../assist/merge');
  const merged = mergeTexts(file, before, result.text, current);
  return merged && (await canBeDrawn(file, merged.text)) ? merged.text : undefined;
}

function openPage(): string | undefined {
  const doc = currentFileDoc();
  return doc && isPagesDoc(doc) ? activePage(doc, useDoc.getState().page)?.id : undefined;
}

function goToPage(page: string): void {
  const { page: written, setPage } = useDoc.getState();
  if (written === page) return;
  if (openPage() !== page) home = { page: home ? home.page : written, left: page };
  isMovingPage = true;
  setPage(page);
  isMovingPage = false;
}

/** Without colors, each side is another drawing: it is seen whole. */
const isMarked = (): boolean => useVersionDiff.getState().comparison?.drawn === true;

/** Draws one side of a page. `isMoved`: what was on the canvas says nothing about where to look now. */
function show(next: Omit<ProposalView, 'change'>, isMoved: boolean): void {
  const { file, text } = useDoc.getState();
  if (!file) return;
  const change = pageChange(file, text, next.text, next.page);
  const side = !change.after ? 'before' : !change.before ? 'after' : next.side;
  if (change.before && next.page !== undefined && openPage() !== undefined) goToPage(next.page);
  useProposalView.setState({ view: { ...next, side, change, isPlaying: next.isPlaying && side === 'after' } });
  compareSides(change, isMoved);
  if (!isMarked()) activeCanvas()?.fitAfterRender?.();
  usePreview.getState().drawInstead(side === 'after' ? { text: next.text, page: next.page } : undefined);
}

/** Someone changed the document: the view goes on with what the proposal leaves on top of that. */
async function fitAgain(): Promise<void> {
  if (isFitting) return;
  isFitting = true;
  try {
    for (let view = viewNow(); view; view = viewNow()) {
      const { text: current } = useDoc.getState();
      const entry = readyEntry(view.id);
      if (!entry) return;
      const text = await resultOn(entry, current).catch(() => undefined);
      const now = viewNow();
      if (now?.id !== view.id || useDoc.getState().text !== current) continue;
      return show({ ...now, text: text ?? now.text, fits: text !== undefined }, false);
    }
  } finally {
    isFitting = false;
  }
}

/** Ends the view and leaves on the canvas what it has; who calls says what comes after. */
function leave(): boolean {
  asked++;
  if (!viewNow()) return false;
  for (const stop of stops) stop();
  stops = [];
  useProposalView.setState({ view: undefined });
  if (useVersionDiff.getState().comparison?.after) stopComparison();
  return true;
}

function watch(): void {
  stops = [
    useDoc.subscribe((s, prev) => {
      if (s.file !== prev.file) {
        home = undefined;
        isPanelAway = false;
        leave();
      } else if (s.text !== prev.text) void fitAgain();
      else if (s.page !== prev.page && !isMovingPage) {
        home = undefined;
        showPage(openPage());
      }
    }),
    useAssist.subscribe((s, prev) => {
      const view = viewNow();
      const isCovered = s.open && !prev.open && layoutOf(useUi.getState()).mobile;
      if (view && (isCovered || !readyEntry(view.id))) closeView();
    }),
    useVersionDiff.subscribe(({ comparison }) => {
      if (!comparison?.after) closeView();
    }),
    useSelection.subscribe(({ selection }) => {
      if (selection.kind !== 'none') useSelection.getState().clear();
    }),
    // The player of the dock plays the document.
    usePlayer.subscribe((s, prev) => {
      if (s.preset !== undefined && prev.preset === undefined) showSide('before');
    }),
  ];
}

/** Shows on the canvas what a ready proposal would leave. */
export async function seeEntry(id: number): Promise<void> {
  closeView();
  const mine = ++asked;
  try {
    for (;;) {
      const entry = readyEntry(id);
      if (!entry) return;
      const { text: current, page: open } = useDoc.getState();
      const text = await resultOn(entry, current);
      if (mine !== asked) return;
      if (useDoc.getState().text !== current) continue;
      if (text === undefined) return useUi.getState().notify(assistApplyTexts().doesNotFit, 'bad');
      const { page } = proposalOf(entry.file, current, { text }, entry.page ?? open);
      echoDone();
      usePlayer.getState().close();
      home = undefined;
      isPanelAway = useAssist.getState().open;
      if (isPanelAway) useAssist.getState().setOpen(false);
      show({ id, side: 'after', page, text, fits: true, isPlaying: false }, true);
      return watch();
    }
  } catch (err) {
    if (mine === asked) useUi.getState().notify(errorText(err), 'bad');
  }
}

export function showSide(side: ViewSide): void {
  const view = viewNow();
  if (view && view.side !== side) show({ ...view, side }, false);
}

export function showPage(page: string | undefined): void {
  const view = viewNow();
  if (view && view.page !== page) show({ ...view, side: 'after', page, isPlaying: false }, true);
}

export function setPlaying(isPlaying: boolean): void {
  const view = viewNow();
  if (!view) return;
  if (isPlaying) usePlayer.getState().close();
  useProposalView.setState({ view: { ...view, isPlaying } });
}

function bringPanel(id: number): void {
  if (!isPanelAway) return;
  isPanelAway = false;
  lastSeen = id;
  useAssist.getState().setOpen(true);
}

function backHome(): void {
  const { page, setPage } = useDoc.getState();
  if (home && page === home.left) setPage(home.page);
  home = undefined;
}

/** The drawing is the document again, and the assistant comes back. */
export function closeView(): void {
  const view = viewNow();
  if (!leave() || !view) return;
  backHome();
  if (view.side === 'after') activeCanvas()?.fitAfterRender?.();
  usePreview.getState().drawInstead(undefined);
  bringPanel(view.id);
}

/** The entry that was being seen, once: the assistant comes back to it. */
export function takeLastSeen(): number | undefined {
  // React asks twice in a row while the editor is being developed.
  queueMicrotask(() => {
    lastSeen = undefined;
  });
  return lastSeen;
}

/** The page that was being seen, when only the proposal had it until now. */
function stayIn(page: string | undefined): void {
  const doc = currentFileDoc();
  if (page !== undefined && doc && isPagesDoc(doc) && activePage(doc, page)?.id === page) useDoc.getState().setPage(page);
  home = undefined;
}

/**
 * Applies a proposal, and ends when it is in the document or cannot be. One that is being seen stays on the canvas, which
 * is the document from then on.
 */
export async function applyEntry(id: number): Promise<void> {
  const view = viewNow();
  if (view?.id !== id) {
    closeView();
    await useAssist.getState().apply(id);
    return;
  }
  if (!view.fits) return;
  leave();
  const { file, page } = useDoc.getState();
  const isApplied = await useAssist.getState().apply(id);
  if (viewNow()) return;
  usePreview.getState().drawInstead(undefined);
  if (useDoc.getState().file !== file) {
    home = undefined;
    isPanelAway = false;
    return;
  }
  if (!isApplied) backHome();
  else if (useDoc.getState().page === page) stayIn(view.page);
  if (!isApplied || !layoutOf(useUi.getState()).mobile) return bringPanel(id);
  // On a phone the assistant would cover what the person has just applied.
  isPanelAway = false;
  const t = collabTexts().preview;
  const canUndo = useAssist.getState().history.some((e) => e.id === id && e.appliedText !== undefined);
  useUi.getState().notify(t.applied, 'info', canUndo ? { label: t.undo, run: () => undoEntry(id) } : undefined);
}

export function discardEntry(id: number): void {
  closeView();
  useAssist.getState().discard(id);
}

export function undoEntry(id: number): void {
  closeView();
  if (!useAssist.getState().undoApply(id)) useUi.getState().notify(collabTexts().preview.cannotUndo, 'bad');
}

/** Whether the two sides are of the same type of diagram. */
export const isSameType = ({ before, after }: PageChange): boolean => before !== undefined && after !== undefined && docKind(before) === docKind(after);
