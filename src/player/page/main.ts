import { langFrom } from 'oak-format/engine/i18n/lang.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { withDelta } from '../heat.js';
import { Programs } from 'oak-format/engine/player/programs.js';
import { Stage } from 'oak-format/engine/player/stage.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { mountBar } from './bar.js';
import { BAR_CSS } from './css.js';
import { BAR_CLASS, type PagePlay } from './data.js';
import { bringIcons } from './platform.js';

const isPlay = (value: unknown): value is PagePlay => isObject(value) && isObject(value.diagram) && typeof value.svg === 'string';

/** Starts when its page is seen: a drawing that is not there has nothing that moves. */
function whenSeen(place: HTMLElement, start: () => void): void {
  let wasSeen = false;
  new ResizeObserver(() => {
    const isSeen = place.getClientRects().length > 0;
    if (isSeen && !wasSeen) start();
    wasSeen = isSeen;
  }).observe(place);
}

function begin(bar: HTMLElement, data: PagePlay): void {
  const place = bar.parentElement;
  if (!place) return;
  bringIcons(data);
  const { heat, svg, diagram } = data;
  const options = data.scope === undefined ? {} : { scope: data.scope };
  const programs = new Programs(svg, diagram as ResolvedDoc, options);
  let stage: Stage | undefined;
  whenSeen(place, () => {
    langFrom(() => data.lang);
    if (stage) {
      stage.reset();
      return;
    }
    const { tap } = playTexts().stage;
    const own = new Stage(programs, { place, ...(programs.ownPreset ? { opens: programs.ownPreset } : {}), calm: matchMedia('(prefers-reduced-motion: reduce)').matches, say: tap });
    stage = own;
    const pick = (index: number): void => {
      const delta = heat?.drawings[index];
      if (delta !== undefined) own.use(programs.on(withDelta(svg, delta)));
    };
    mountBar(bar, own, programs, heat && { column: heat.column, names: heat.names, pick });
  });
}

const style = document.createElement('style');
style.textContent = BAR_CSS;
const viewport = document.createElement('meta');
viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(style, viewport);
for (const bar of document.querySelectorAll<HTMLElement>(`.${BAR_CLASS}`)) {
  const data: unknown = JSON.parse(bar.nextElementSibling?.textContent ?? 'null');
  if (isPlay(data)) begin(bar, data);
}
