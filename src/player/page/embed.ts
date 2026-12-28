import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveIcon, type ResolvedIcon } from 'oak-format/engine/icons.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { platform } from 'oak-format/engine/platform/index.js';
import { ROOT } from '../../root.js';
import { heatMoments, heatSpecAt } from 'oak-format/engine/render/frames.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { icon, withPageIds } from 'oak-format/engine/svg.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { deltaOf } from '../heat.js';
import { isPlayable } from 'oak-format/engine/player/programs.js';
import { publicDiagram } from '../public.js';
import { BAR_CLASS, type PagePlay } from './data.js';

/* What an HTML file gets so that a person can touch its drawings, choose a case and move the hour of a heat map. */

/** Built by scripts/page-player.ts. */
export const PLAYER_FILE = join(ROOT, 'assets', 'page-player.js');

const plain = (spec: DiagramSpec): JsonObject => {
  const read: unknown = JSON.parse(JSON.stringify(spec));
  return isObject(read) ? read : {};
};

function iconsOf(diagram: JsonObject): Pick<PagePlay, 'icons' | 'symbols'> {
  const icons: Record<string, ResolvedIcon> = {};
  const symbols: Record<string, string> = {};
  for (const { icon: name } of Object.values(definitionsIn(diagram).packets ?? {})) {
    const found = name === undefined ? undefined : resolveIcon(name);
    if (name === undefined || !found || found.kind === 'local' || found.kind === 'own') continue;
    icons[name] = found;
    for (const [, id = ''] of icon(name, 0, 0, 1).matchAll(/href="#([^"]+)"/g)) {
      const symbol = platform.icons.symbol(id);
      if (symbol !== undefined) symbols[id] = symbol;
    }
  }
  return { icons, symbols };
}

async function heatIn(spec: DiagramSpec, svg: string, own: (svg: string) => string): Promise<PagePlay['heat']> {
  const moments = heatMoments(spec);
  if (moments.length < 2) return undefined;
  const drawings = await Promise.all(moments.map(async (moment) => deltaOf(svg, own((await renderDiagram(heatSpecAt(spec, moment))).svg))));
  return { column: spec.heat?.time ?? '', names: moments.map(String), drawings };
}

/** In a script nothing may look like its end. */
const inScript = (value: PagePlay): string => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');

export interface PagePlace {
  /** The mark of the drawing in a page that has others. */
  scope?: string;
  /** Its page, counted from 1: two drawings of a file never have the same ids. */
  page?: number;
}

/** The bar of a drawing and its data, to go under it; undefined when there is nothing to touch. */
export async function playerBar(spec: DiagramSpec, { svg: drawn }: RenderedDiagram, { scope, page = 1 }: PagePlace = {}): Promise<string | undefined> {
  const diagram = plain(spec);
  const own = (svg: string): string => (page > 1 ? withPageIds(svg, page) : svg);
  const svg = own(drawn);
  const heat = await heatIn(spec, svg, own);
  if (!heat && !isPlayable(diagram)) return undefined;
  const data: PagePlay = { lang: spec.lang ?? 'es', diagram: publicDiagram(diagram), svg, ...(scope === undefined ? {} : { scope }), ...(heat ? { heat } : {}), ...iconsOf(diagram) };
  return `<div class="${BAR_CLASS}"></div><script type="application/json">${inScript(data)}</script>`;
}

/** The page with the player of its bars; the same page when it has none. */
export function withPlayer(html: string): string {
  if (!html.includes(`<div class="${BAR_CLASS}"></div>`)) return html;
  const end = html.lastIndexOf('</body>');
  return `${html.slice(0, end)}<script>${readFileSync(PLAYER_FILE, 'utf8')}</script>${html.slice(end)}`;
}
