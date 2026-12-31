import { objectAt } from 'oak-format/engine/model/path.js';
import { isDropAnchor, moveCommit } from '../../../spec/parts/gitgraph';
import { currentDoc } from '../../../store/doc';
import { idOf, outline, svgUnit } from '../dom';
import { clearLayer, drawTarget } from '../overlay';
import { editParts } from '../part-actions';
import { seenBox } from '../turn';
import { Lift, partAt } from './drag';
import type { PartGesture } from './types';

const REFUSED_STYLE = 'stroke:#e5484d;stroke-dasharray:6 4';

function drawRefused(svg: SVGSVGElement, group: SVGGElement | undefined): void {
  const l = clearLayer(svg, 'drop');
  if (group) outline(l, seenBox(group), 4 * svgUnit(svg), 'tgt refused').setAttribute('style', REFUSED_STYLE);
}

/** Drag a commit onto another commit or branch start: it then runs right after it, on that branch, when the script stays valid. */
export const gitgraphGesture: PartGesture = {
  grip(group) {
    const doc = currentDoc();
    return doc && objectAt(doc, idOf(group))?.do === 'commit' ? '' : undefined;
  },
  start(svg, press) {
    const doc = currentDoc();
    if (!doc) return undefined;
    const lift = new Lift(svg, [press.group]);
    let target: string | undefined;
    return {
      move(p) {
        lift.shift(p.x - press.p0.x, p.y - press.p0.y);
        const hit = partAt(svg, p, (path) => path !== press.path && isDropAnchor(doc, path));
        const path = hit && idOf(hit);
        if (path !== undefined && moveCommit(doc, press.path, path)) {
          target = path;
          drawTarget(svg, path);
        } else {
          target = undefined;
          drawRefused(svg, hit);
        }
      },
      finish() {
        clearLayer(svg, 'drop');
        lift.drop();
        const to = target;
        return to !== undefined && editParts((d) => moveCommit(d, press.path, to));
      },
      restore() {
        clearLayer(svg, 'drop');
        lift.restore();
      },
    };
  },
};
