import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import { isObject, type Box, type JsonObject } from 'oak-format/engine/model/model.js';
import { nodeIds } from 'oak-format/engine/model/ops.js';
import { groupOf } from './dom';
import { shapeEl } from './shape-dom';
import { seenBox } from './turn';
import { CLS } from './svg-names';

const MAX_TRIES = 3;

interface FollowView {
  fit: () => void;
  reveal: (box: Box) => void;
  visible: (box: Box) => boolean;
}

interface Pending {
  ids: string[];
  then: ((svg: SVGSVGElement) => void) | undefined;
  tries: number;
}

/** Manual (unlocked) positions and node count: a drop of every manual position with the same nodes is an auto-layout. */
export interface LayoutSig {
  free: number;
  nodes: number;
}

export function layoutSig(doc: JsonObject | undefined): LayoutSig | undefined {
  if (!doc) return undefined;
  const pos = isObject(doc.positions) ? Object.values(doc.positions) : [];
  return { free: pos.filter((p) => !(isObject(p) && p.locked === true)).length, nodes: nodeIds(doc).length };
}

export const isAutoLayout = (before: LayoutSig | undefined, after: LayoutSig | undefined): boolean =>
  !!before && !!after && before.free > 0 && after.free === 0 && before.nodes === after.nodes;

/**
 * Moves the view after the next render that shows a change: a full fit after an auto-layout, or a pan (zooming out
 * only when needed) when new nodes landed outside the visible area. Nothing moves otherwise.
 */
export class ViewFollow {
  private fitNext = false;
  private pending: Pending[] = [];

  constructor(private readonly view: FollowView) {}

  requestFit(): void {
    this.fitNext = true;
  }

  follow(ids: string[], then?: (svg: SVGSVGElement) => void): void {
    this.pending.push({ ids, then, tries: 0 });
  }

  rendered(svg: SVGSVGElement | undefined): void {
    if (this.fitNext) {
      this.fitNext = false;
      this.view.fit();
    }
    if (!svg) return;
    this.pending = this.pending.filter((p) => {
      const boxes = p.ids.flatMap((id) => {
        const g = groupOf(svg, CLS.node, id) ?? shapeEl(svg, id);
        return g ? [seenBox(g)] : [];
      });
      if (boxes.length < p.ids.length && ++p.tries < MAX_TRIES) return true;
      const all = unionBox(boxes);
      if (all && !this.view.visible(all)) this.view.reveal(all);
      p.then?.(svg);
      return false;
    });
  }
}
