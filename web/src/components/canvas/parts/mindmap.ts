import { isInside } from 'oak-format/engine/model/path.js';
import { adopt } from '../../../spec/parts/mindmap';
import { idOf } from '../dom';
import { clearLayer, drawTarget } from '../overlay';
import { editParts } from '../part-actions';
import { Lift, partAt } from './drag';
import type { PartGesture } from './types';

/** Drag a node onto another node to make it that node's last child (never onto itself or its own subtree). */
export const mindmapGesture: PartGesture = {
  grip: (group) => (idOf(group) === 'root' ? undefined : ''),
  start(svg, press) {
    const lift = new Lift(svg, [press.group]);
    let target: string | undefined;
    return {
      move(p) {
        lift.shift(p.x - press.p0.x, p.y - press.p0.y);
        const hit = partAt(svg, p, (path) => path !== press.path && !isInside(path, press.path));
        target = hit && idOf(hit);
        drawTarget(svg, target);
      },
      finish() {
        clearLayer(svg, 'drop');
        lift.drop();
        const to = target;
        return to !== undefined && editParts((doc) => adopt(doc, press.path, to));
      },
      restore() {
        clearLayer(svg, 'drop');
        lift.restore();
      },
    };
  },
};
