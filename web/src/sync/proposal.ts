import { DOC_META } from 'oak-sync';
import * as Y from 'yjs';
import {
  applicableProposal,
  discardProposal as discardCore,
  mergeProposal,
  PROPOSAL_KEY,
  readProposal,
  settleProposal,
  type ConnectorProposal,
} from '../../../src/sync/proposal.ts';
import { diffDocs, isChanged, isDiffable, withDefinitions, type DiffItem, type DocDiff } from '../../../src/model/diff.ts';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { useDoc } from '../store/doc';
import { subscribeOpenDoc } from './session';
import { LOCAL_ORIGIN } from './yjs';

/**
 * Calls `listener` with the proposal of the open shared document now and on every change (undefined: none, or no
 * document open). Returns the unsubscribe.
 */
export function watchProposal(listener: (proposal: ConnectorProposal | undefined, ydoc: Y.Doc | undefined) => void): () => void {
  let stopMeta: (() => void) | undefined;
  const stopDoc = subscribeOpenDoc((ydoc) => {
    stopMeta?.();
    stopMeta = undefined;
    if (!ydoc) return listener(undefined, undefined);
    const meta = ydoc.getMap(DOC_META);
    const onMeta = (event: Y.YMapEvent<unknown>): void => {
      if (event.keysChanged.has(PROPOSAL_KEY)) listener(readProposal(ydoc), ydoc);
    };
    meta.observe(onMeta);
    stopMeta = () => meta.unobserve(onMeta);
    listener(readProposal(ydoc), ydoc);
  });
  return () => {
    stopMeta?.();
    stopDoc();
  };
}

/** A relation name the connector already wrapped, «(ya no está)», wrapped once more by the list's «from → to (name)». */
const WRAPPED_TWICE = /\(\(([^()]*)\)\)$/;

const onceWrapped = (item: DiffItem): DiffItem => ({ ...item, label: item.label.replace(WRAPPED_TWICE, '($1)') });

/** What the proposal changes, element by element, for graph diagrams; undefined when it cannot be drawn as a list. */
export function proposalDiff(proposal: ConnectorProposal): DocDiff | undefined {
  const { base, content } = proposal;
  if (!base || !content || !isDiffable(content)) return undefined;
  const diff = withDefinitions(diffDocs(resolveLook(base), resolveLook(content)), base, content);
  return isChanged(diff) ? { ...diff, items: diff.items.map(onceWrapped) } : undefined;
}

/**
 * Applies the proposal as one local edit (Ctrl+Z undoes it), then records its commit as the document's source and
 * clears it. False when there is nothing to apply or the text on screen does not parse.
 */
export function applyProposal(ydoc: Y.Doc): boolean {
  const proposal = applicableProposal(ydoc);
  if (!proposal) return false;
  if (!useDoc.getState().editFile((doc) => mergeProposal(doc, proposal.base, proposal.content))) return false;
  settleProposal(ydoc, LOCAL_ORIGIN, proposal);
  return true;
}

export { mergeProposal, PROPOSAL_KEY, readProposal, type ConnectorProposal };

export const discardProposal = (ydoc: Y.Doc): void => discardCore(ydoc, LOCAL_ORIGIN);
