import type { Trace, TraceCall } from 'oak-format/engine/model/data/types.js';
import { traceProblems } from 'oak-format/engine/model/data/trace-rules.js';
import { boxKeys, boxOfRow, endsKey } from 'oak-format/engine/model/data/endpoint-names.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';

/* The calls of a trace as a tree: beside is at the same time, under is after. */

/** `[0, 2]` is the third call that waits for the first one. */
export type CallPath = readonly number[];
export type CallHow = 'after' | 'together';
export interface PlacedCall {
  call: TraceCall;
  path: CallPath;
}

const isTrace = (v: unknown): v is Trace => traceProblems(v).length === 0;
/** Each trace in its place of the file; undefined for one that is badly written. */
export const tracesIn = (doc: JsonObject | undefined): (Trace | undefined)[] => objects(doc?.traces).map((trace) => (isTrace(trace) ? trace : undefined));

/** In the order in which they are drawn. */
export const walkCalls = (calls: readonly TraceCall[], above: CallPath = []): PlacedCall[] =>
  calls.flatMap((call, i) => {
    const path = [...above, i];
    return [{ call, path }, ...walkCalls(call.calls ?? [], path)];
  });

export const samePath = (a: CallPath | undefined, b: CallPath): boolean => a !== undefined && a.length === b.length && a.every((n, i) => n === b[i]);

export function callAt(calls: readonly TraceCall[], [first, ...rest]: CallPath): TraceCall | undefined {
  const call = first === undefined ? undefined : calls[first];
  return rest.length === 0 ? call : callAt(call?.calls ?? [], rest);
}

/** A call without an empty list, which the file does not take. */
const withCalls = ({ from, to }: TraceCall, calls: readonly TraceCall[]): TraceCall => ({ from, to, ...(calls.length > 0 ? { calls: [...calls] } : {}) });

/** The same tree with the list that `path` is in changed. */
function inList(calls: readonly TraceCall[], [first = 0, ...rest]: CallPath, change: (list: readonly TraceCall[], at: number) => readonly TraceCall[]): TraceCall[] {
  if (rest.length === 0) return [...change(calls, first)];
  return calls.map((call, i) => (i === first ? withCalls(call, inList(call.calls ?? [], rest, change)) : call));
}

const last = (path: CallPath): number => path.at(-1) ?? 0;

export interface TreeEdit {
  calls: TraceCall[];
  /** Where the call is now. */
  path: CallPath;
}

/** Adds a call after the one at `at`, or at the same time as it. */
export function addCall(calls: readonly TraceCall[], at: CallPath | undefined, how: CallHow, call: TraceCall): TreeEdit {
  const near = at === undefined ? undefined : callAt(calls, at);
  if (at === undefined || !near) return { calls: [...calls, call], path: [calls.length] };
  if (how === 'after') {
    const under = near.calls ?? [];
    return { calls: inList(calls, at, (list, i) => list.map((item, j) => (j === i ? withCalls(item, [...under, call]) : item))), path: [...at, under.length] };
  }
  return { calls: inList(calls, at, (list, i) => [...list.slice(0, i + 1), call, ...list.slice(i + 1)]), path: [...at.slice(0, -1), last(at) + 1] };
}

/** Takes a call out; the ones that waited for it take its place. */
export const removeCall = (calls: readonly TraceCall[], path: CallPath): TraceCall[] => inList(calls, path, (list, i) => list.flatMap((item, j) => (j === i ? (item.calls ?? []) : [item])));

const without = (calls: readonly TraceCall[], path: CallPath): TraceCall[] => inList(calls, path, (list, i) => list.filter((_, j) => j !== i));

/** Whether `path` is the call at `above`, or one of those that wait for it. */
export const isWithin = (path: CallPath, above: CallPath): boolean => above.every((n, i) => n === path[i]);

/** Puts a call, with those that wait for it, after another one, or at the start; undefined when it is there already or cannot go there. */
export function moveCall(calls: readonly TraceCall[], path: CallPath, after: CallPath | undefined): TreeEdit | undefined {
  const call = callAt(calls, path);
  const list = path.slice(0, -1);
  if (!call || samePath(list, after ?? [])) return undefined;
  const rest = without(calls, path);
  if (!after) return { calls: [...rest, call], path: [rest.length] };
  if (isWithin(after, path) || !callAt(calls, after)) return undefined;
  // Those that came after it in its list are one place back now.
  const isBehind = isWithin(after, list) && (after[list.length] ?? 0) > last(path);
  return addCall(rest, isBehind ? after.map((n, i) => (i === list.length ? n - 1 : n)) : after, 'after', call);
}

export interface Connection {
  index: number;
  from: string;
  to: string;
}

/** The connections of the diagram, one for each pair of ends. */
export function connectionsIn(doc: JsonObject | undefined): Connection[] {
  const out: Connection[] = [];
  const known = new Set<string>();
  const { edges } = doc ?? {};
  (Array.isArray(edges) ? edges : []).forEach((edge, index) => {
    const [{ from, to } = {}] = objects([edge]);
    if (typeof from !== 'string' || typeof to !== 'string' || known.has(endsKey(from, to))) return;
    known.add(endsKey(from, to));
    out.push({ index, from, to });
  });
  return out;
}

/** The connection of a call; one that goes to a row of a box may have only that of the box, and one that goes to a box, that of a row. */
export function connectionOf(connections: readonly Connection[], from: string, to: string): Connection | undefined {
  const box = (id: string): string => boxOfRow(id) || id;
  const between = (start: string, end: string): Connection | undefined => connections.find((c) => c.from === start && c.to === end);
  return between(from, to) ?? connections.find((c) => boxKeys(c.from, c.to, (end) => end.includes('.')).includes(endsKey(from, to))) ?? between(box(from), box(to));
}

export function latencyIn(doc: JsonObject, connections: readonly Connection[]): (from: string, to: string) => number | undefined {
  const { edges } = doc;
  return (from, to) => {
    const found = connectionOf(connections, from, to);
    const [edge] = objects(found && Array.isArray(edges) ? edges.slice(found.index, found.index + 1) : []);
    return typeof edge?.latencyMs === 'number' ? edge.latencyMs : undefined;
  };
}
