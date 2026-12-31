import type { JsonObject } from 'oak-format/engine/model/model.js';
import { lockTest, placedIds } from 'oak-format/engine/model/ops.js';
import { groupOf, shape } from './dom';
import { cornerOf } from './pins';
import { turnedOf } from './turn';
import { clearLayer } from './overlay';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { CLS } from './svg-names';

const BODY = 'M-3.5 -0.5h7v5h-7z';
const SHACKLE = 'M-2.2 -0.5v-1.9a2.2 2.2 0 0 1 4.4 0v1.9';

/** Small padlock on the top-right corner of every locked node; it keeps its screen size at any zoom. */
export function drawLocks(svg: SVGSVGElement, doc: JsonObject | undefined): void {
  const l = clearLayer(svg, 'locks');
  if (!doc) return;
  for (const id of placedIds(doc).filter(lockTest(doc))) {
    const g = groupOf(svg, CLS.node, id);
    if (!g) continue;
    const at = cornerOf(turnedOf(g));
    const badge = shape(shape(l, 'g', { class: 'lock', 'data-id': id, transform: `translate(${at.x} ${at.y})` }), 'g', { class: 'lock-k' });
    shape(badge, 'title', {}).textContent = canvasTexts().locks.locked;
    shape(badge, 'circle', { r: 7.5 });
    shape(badge, 'path', { d: SHACKLE, class: 'lock-s' });
    shape(badge, 'path', { d: BODY, class: 'lock-b' });
  }
}
