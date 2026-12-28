import { GRAPHS, isGraphKind } from 'oak-format/engine/model/graph.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { type Selection, selectionParts } from '../store/selected';

/**
 * Random tab id. `crypto.randomUUID` exists only in secure contexts (HTTPS or localhost); the panel is also
 * opened over plain HTTP on the LAN, where `getRandomValues` is still available.
 */
export function newClientId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Identifies this tab to the server: its panel report is kept per tab and dropped when the tab's event stream closes. */
export const PANEL_CLIENT_ID = newClientId();

/** Selection as element references for the agent: ids for nodes, zones and lanes; a JSON path such as "edges.2" for an edge. */
export function selectionRefs(sel: Selection, doc: JsonObject | undefined): string[] {
  if (sel.kind === 'lane') return [sel.id];
  const { nodes, zones, shapes, edges } = selectionParts(sel);
  const kind = doc ? docKind(doc) : undefined;
  const list = isGraphKind(kind) ? GRAPHS[kind].edges : 'edges';
  return [...nodes, ...zones, ...shapes, ...edges.map((index) => `${list}.${index}`)];
}
