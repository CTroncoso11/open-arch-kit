import * as Y from 'yjs';
import { z } from 'zod';
import { DOC_META, DOC_ROOT, jsonSync, type Json, type JsonObject } from './json-yjs.js';

const sync = jsonSync(Y);

/** Key of the document settings (`meta`) that holds the connector's pending proposal. */
export const PROPOSAL_KEY = 'proposal';

const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const JsonObjectSchema = z.custom<JsonObject>(isObject);

export const ProposalSchema = z.object({
  source: z.object({ repo: z.string(), commit: z.string().optional(), at: z.string() }),
  summary: z.object({ added: z.number(), removed: z.number(), changed: z.number(), definitions: z.array(z.string()).optional() }),
  /** The top-level keys of the diagram the connector changed, as they were and as it proposes them; absent when too big. */
  base: JsonObjectSchema.optional(),
  content: JsonObjectSchema.optional(),
});

export type ConnectorProposal = z.infer<typeof ProposalSchema>;

export function readProposal(ydoc: Y.Doc): ConnectorProposal | undefined {
  const parsed = ProposalSchema.safeParse(ydoc.getMap(DOC_META).get(PROPOSAL_KEY));
  return parsed.success ? parsed.data : undefined;
}

/**
 * `current` with the proposal on top, three-way: only what the connector changed from the diagram it saw goes in, so
 * what people did since (moves, new boxes, renames) stays.
 */
export function mergeProposal(current: JsonObject, base: JsonObject, content: JsonObject): JsonObject {
  const scratch = new Y.Doc();
  try {
    const root = scratch.getMap(DOC_ROOT);
    scratch.transact(() => sync.applyJson(root, current));
    scratch.transact(() => sync.applyChanges(root, base, content));
    return sync.readDoc(scratch);
  } finally {
    scratch.destroy();
  }
}

/** Records the proposal's commit as the document's source and clears the proposal, in one transaction with `origin`. */
export function settleProposal(ydoc: Y.Doc, origin: unknown, proposal: ConnectorProposal, apply?: () => void): void {
  const meta = ydoc.getMap(DOC_META);
  ydoc.transact(() => {
    apply?.();
    meta.set('source', proposal.source as Json);
    meta.delete(PROPOSAL_KEY);
  }, origin);
}

/** The proposal as far as it can be applied (a proposal too big to carry keeps only its summary). */
export function applicableProposal(ydoc: Y.Doc): (ConnectorProposal & { base: JsonObject; content: JsonObject }) | undefined {
  const proposal = readProposal(ydoc);
  return proposal?.base && proposal.content ? { ...proposal, base: proposal.base, content: proposal.content } : undefined;
}

/**
 * Applies the proposal three-way straight into the shared document, then settles it. False when there is nothing to
 * apply. Whoever holds the diagram as text (the web editor) merges with `mergeProposal` and calls `settleProposal`.
 */
export function acceptProposal(ydoc: Y.Doc, origin: unknown): boolean {
  const proposal = applicableProposal(ydoc);
  if (!proposal) return false;
  settleProposal(ydoc, origin, proposal, () => sync.applyChanges(ydoc.getMap(DOC_ROOT), proposal.base, proposal.content));
  return true;
}

export function discardProposal(ydoc: Y.Doc, origin: unknown): void {
  ydoc.transact(() => ydoc.getMap(DOC_META).delete(PROPOSAL_KEY), origin);
}
