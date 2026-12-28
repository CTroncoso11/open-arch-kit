import { isDeepStrictEqual } from 'node:util';
import { fourChanges } from '../model/four-diff.js';
import type { Json, JsonObject } from '../sync/json-yjs.js';
import { PROPOSAL_KEY } from '../sync/proposal.js';

export { PROPOSAL_KEY };
/** Above this many characters of JSON the proposal keeps only its summary: the panel cannot apply it. */
export const MAX_PROPOSAL_CHARS = 512 * 1024;

export interface ProposalSource {
  repo: string;
  commit?: string;
  at: string;
}

/** Where the diagram comes from, as `meta.source` keeps it. */
export const sourceJson = ({ repo, commit, at }: ProposalSource): JsonObject => ({ repo, at, ...(commit !== undefined && { commit }) });

export interface ProposalSummary {
  added: number;
  removed: number;
  changed: number;
  /** What changed in a package, a template, a value or an effect, in words. */
  definitions?: string[];
}

const isObject = (v: Json | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What names an item of a list: its id, its two ends, or its name. */
function itemKey(item: Json): string | undefined {
  if (!isObject(item)) return undefined;
  if (typeof item.id === 'string') return item.id;
  if (typeof item.from === 'string' && typeof item.to === 'string') return `${item.from}\u0000${item.to}`;
  return typeof item.name === 'string' ? item.name : undefined;
}

const keyedList = (v: Json | undefined): v is Json[] => v === undefined || (Array.isArray(v) && v.every((item) => itemKey(item) !== undefined));

function countList(a: Json[], b: Json[], into: ProposalSummary): void {
  const before = new Map(a.map((item) => [itemKey(item) ?? '', item]));
  const after = new Map(b.map((item) => [itemKey(item) ?? '', item]));
  for (const [key, item] of after) {
    const was = before.get(key);
    if (was === undefined) into.added++;
    else if (!isDeepStrictEqual(was, item) && isObject(was) && isObject(item) && countObject(was, item, into)) into.changed++;
  }
  for (const key of before.keys()) if (!after.has(key)) into.removed++;
}

/** Counts the changes inside the lists of items `a` and `b` hold; returns whether a field of their own changed too. */
function countObject(a: JsonObject, b: JsonObject, into: ProposalSummary): boolean {
  let own = false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const from = a[key];
    const to = b[key];
    if (isDeepStrictEqual(from, to)) continue;
    if ((from !== undefined || to !== undefined) && keyedList(from) && keyedList(to)) countList(from ?? [], to ?? [], into);
    else own = true;
  }
  return own;
}

/** How many items `next` adds, removes and changes compared with `current` (a box, a class, a relation, a setting). */
export function summarize(current: JsonObject, next: JsonObject): ProposalSummary {
  const summary: ProposalSummary = { added: 0, removed: 0, changed: 0 };
  if (countObject(current, next, summary)) summary.changed++;
  const definitions = fourChanges(current, next);
  return definitions.length > 0 ? { ...summary, definitions } : summary;
}

export const changeCount = (s: ProposalSummary): number => s.added + s.removed + s.changed;

export interface Proposal {
  summary: ProposalSummary;
  /** What goes into `meta.proposal`: null when nothing would change. */
  meta: JsonObject | null;
}

/**
 * The connector's proposal to turn `current` into `next`, kept in the document settings until someone applies or
 * discards it. `base` and `content` hold only the top-level keys that differ (and `type`), which is all a three-way
 * apply needs; past MAX_PROPOSAL_CHARS they are left out and only the summary stays.
 */
export function proposalOf(current: JsonObject, next: JsonObject, source: ProposalSource): Proposal {
  const summary = summarize(current, next);
  if (changeCount(summary) === 0) return { summary, meta: null };
  const changed = [...new Set([...Object.keys(current), ...Object.keys(next)])].filter((key) => key === 'type' || !isDeepStrictEqual(current[key], next[key]));
  const pick = (doc: JsonObject): JsonObject => Object.fromEntries(changed.flatMap((key) => (doc[key] === undefined ? [] : [[key, doc[key]]])));
  const head: JsonObject = {
    source: sourceJson(source),
    summary: { ...summary },
  };
  const full: JsonObject = { ...head, base: pick(current), content: pick(next) };
  return { summary, meta: JSON.stringify(full).length > MAX_PROPOSAL_CHARS ? head : full };
}
