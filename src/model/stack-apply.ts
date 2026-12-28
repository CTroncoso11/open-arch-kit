import type { JsonObject, Patch } from 'oak-format/engine/model/model.js';
import { patchNode } from 'oak-format/engine/model/ops.js';
import { findShape, patchShape } from 'oak-format/engine/model/shapes.js';

/** Writes the z values onto the nodes and shapes (0 removes the key), leaving every array in its order. */
export function applyStack(doc: JsonObject, changes: ReadonlyMap<string, number>): JsonObject {
  let out = doc;
  for (const [id, z] of changes) {
    const patch: Patch = { z: z === 0 ? undefined : z };
    out = findShape(out, id) ? patchShape(out, id, patch) : patchNode(out, id, patch);
  }
  return out;
}
