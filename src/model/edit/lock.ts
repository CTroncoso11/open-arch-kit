import { isObject, type Box, type JsonObject } from 'oak-format/engine/model/model.js';
import { pinAll } from 'oak-format/engine/model/ops.js';
import { produce } from 'oak-format/engine/model/path.js';

/**
 * Locks or unlocks the layout boxes of `ids` (`positions[id].locked`). Locking pins every box first, like a move, so the
 * locked ones have a position to keep; unlocking leaves the position as it is.
 */
export function setLocked(doc: JsonObject, ids: readonly string[], on: boolean, boxes: Record<string, Box>): JsonObject {
  return produce(on ? pinAll(doc, boxes) : doc, (d) => {
    const pos = d.positions;
    if (!isObject(pos)) return;
    for (const id of ids) {
      const p = Object.hasOwn(pos, id) ? pos[id] : undefined;
      if (!isObject(p)) continue;
      if (on) p.locked = true;
      else delete p.locked;
    }
  });
}
