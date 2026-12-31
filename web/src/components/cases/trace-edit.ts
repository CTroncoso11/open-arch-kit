import { create } from 'zustand';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { TraceCall } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { edgeRef, runUi } from '../../commands/run';
import { currentDoc, useDoc, type HistoryMode } from '../../store/doc';
import { useAnimationPanel } from '../canvas/player/store';
import { addCall, connectionsIn, moveCall, removeCall, samePath, tracesIn, walkCalls, type CallHow, type CallPath, type TreeEdit } from './trace-tree';

/* The trace that is open and its edits, each one through `trace_edit` and one undo step. */

interface OpenTrace {
  /** Its place in the file; the one after the last is a new one, which starts with its first call. */
  at: number | undefined;
  /** What it said when it was seen last, to find it again when others change the list. */
  seen: string | undefined;
  /** The call that the next one goes with; the last one when it is missing. */
  near: CallPath | undefined;
  how: CallHow;
  /** The call whose editor is open. */
  chosen: CallPath | undefined;
  /** What a drag would write, seen in the bars and on the canvas before it is written. */
  pulled: { from: string; to: string; ms: number } | undefined;
}

const CLOSED: OpenTrace = { at: undefined, seen: undefined, near: undefined, how: 'after', chosen: undefined, pulled: undefined };
export const useOpenTrace = create<OpenTrace>()(() => CLOSED);

const written = (doc: JsonObject | undefined): string[] => objects(doc?.traces).map((trace) => JSON.stringify(trace));

export const openTrace = (at: number | undefined): void => useOpenTrace.setState({ ...CLOSED, at, seen: at === undefined ? undefined : written(currentDoc())[at] });
const goOnFrom = (near: CallPath): void => useOpenTrace.setState({ near, chosen: undefined });
/** Opens the editor of a call, which is also where the next one goes on from; without one, it closes. */
export const chooseCall = (chosen: CallPath | undefined): void => useOpenTrace.setState({ chosen, near: chosen });
export const pullCall = (pulled: OpenTrace['pulled']): void => useOpenTrace.setState({ pulled });

/** Writes the time of a drag. Others can change the connections while it lasts, so its place is looked for at the end; one that is gone takes nothing. */
export function dropPull({ from, to, ms }: NonNullable<OpenTrace['pulled']>): boolean {
  const found = connectionsIn(currentDoc()).find((line) => line.from === from && line.to === to);
  return found !== undefined && setLatency(found.index, ms);
}
export const setHow = (how: CallHow): void => useOpenTrace.setState({ how });

const run = (args: JsonObject, mode: HistoryMode = 'push'): boolean => runUi('trace_edit', args, { keepSelection: true, mode }).changed;

function openCalls(): { at: number; calls: readonly TraceCall[]; isNew: boolean } | undefined {
  const { at } = useOpenTrace.getState();
  if (at === undefined) return undefined;
  const traces = tracesIn(currentDoc());
  return { at, calls: traces[at]?.calls ?? [], isNew: at >= traces.length };
}

/** Writes the connection that was touched as the next call. The first one makes the trace, with the text of the connection as its name. */
export function touchConnection(from: string, to: string): boolean {
  const open = openCalls();
  if (!open) return false;
  const { near, how } = useOpenTrace.getState();
  const next = addCall(open.calls, near ?? walkCalls(open.calls).at(-1)?.path, how, { from, to });
  if (!open.isNew) return writeCalls(next);
  const doc = currentDoc();
  const edge = objects(doc?.edges).find((line) => line.from === from && line.to === to);
  const title = typeof edge?.label === 'string' && edge.label.trim() !== '' ? edge.label.trim() : casesPanelTexts().traces.newTitle(open.at + 1);
  if (!run({ action: 'add', title, calls: next.calls })) return false;
  goOnFrom(next.path);
  return true;
}

function writeCalls({ calls, path }: TreeEdit): boolean {
  const { at } = useOpenTrace.getState();
  if (at === undefined || !run({ action: 'set', at, calls })) return false;
  goOnFrom(path);
  return true;
}

/** Makes a call wait for another one, or for nobody, with its editor still open. */
export function startAfter(path: CallPath, after: CallPath | undefined): void {
  const next = moveCall(openCalls()?.calls ?? [], path, after);
  if (next && writeCalls(next)) chooseCall(next.path);
}

export function dropCall(path: CallPath): void {
  const { at } = useOpenTrace.getState();
  if (at !== undefined && run({ action: 'set', at, calls: removeCall(openCalls()?.calls ?? [], path) })) chooseCall(undefined);
}

export const setTrace = (at: number, fields: { title: string } | { limitMs: number | null }, mode?: HistoryMode): boolean => run({ action: 'set', at, ...fields }, mode);
export const deleteTrace = (at: number): boolean => run({ action: 'delete', at });

/** The time of a connection, in all the traces that go through it. */
export const setLatency = (edge: number, latencyMs: number, mode: HistoryMode = 'push'): boolean => runUi('set_fields', { ids: [edgeRef(edge)], fields: { latencyMs } }, { keepSelection: true, mode }).changed;

export const canTrace = (doc: JsonObject | undefined): boolean => connectionsIn(doc).length > 0;

useDoc.subscribe((s, prev) => {
  const { at, seen, near, chosen } = useOpenTrace.getState();
  if (at === undefined) return;
  if (s.file !== prev.file || s.page !== prev.page) return openTrace(undefined);
  const doc = s.text === prev.text ? undefined : currentDoc();
  if (!doc) return;
  const now = written(doc);
  if (now[at] === seen) return;
  const moved = seen === undefined ? -1 : now.indexOf(seen);
  if (moved >= 0) return useOpenTrace.setState({ at: moved });
  // A new one can come back to nothing with undo, and goes on in the same place.
  if (at > now.length) return openTrace(undefined);
  const calls = tracesIn(doc)[at]?.calls ?? [];
  const isThere = (wanted: CallPath | undefined): boolean => walkCalls(calls).some(({ path }) => samePath(wanted, path));
  useOpenTrace.setState({ seen: now[at], ...(isThere(near) ? {} : { near: undefined }), ...(isThere(chosen) ? {} : { chosen: undefined }) });
});
useAnimationPanel.subscribe((s) => {
  if ((!s.open || s.tab !== 'times') && useOpenTrace.getState().at !== undefined) openTrace(undefined);
});
