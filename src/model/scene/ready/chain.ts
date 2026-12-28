import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { ACTIONS_MAX, SCENE_MAX_MS } from 'oak-format/engine/model/limits.js';
import type { ReadyTexts } from '../../../i18n/ready.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { buildResult } from './http.js';
import { playAction } from './motions.js';
import type { ReadyDrawing, ReadyLink, ReadyPiece, ReadyResult } from './index.js';

export type ChainOrder = 'flechas' | 'arriba' | 'izquierda' | 'centro';
export const CHAIN_EFFECTS = ['rebote', 'gelatina', 'brilla', 'aparece'] as const;
export type ChainEffect = (typeof CHAIN_EFFECTS)[number];

export interface ChainOptions {
  effect: ChainEffect;
  order: ChainOrder;
  gapMs: number;
}

const byY = (a: ReadyPiece, b: ReadyPiece): number => a.y - b.y || a.x - b.x;
const byX = (a: ReadyPiece, b: ReadyPiece): number => a.x - b.x || a.y - b.y;

/** Boxes without an arrow into them go first, and each one is followed level by level; then what is left, from the top. */
const flechas = (boxes: readonly ReadyPiece[], links: readonly ReadyLink[]): string[] => {
  const left = new Set(boxes.map((box) => box.id));
  const order: string[] = [];
  const walk = (start: string): void => {
    let head = order.length;
    order.push(start);
    left.delete(start);
    for (let id = order[head]; id !== undefined; id = order[++head]) {
      for (const link of links) if (link.from === id && left.delete(link.to)) order.push(link.to);
    }
  };
  const roots = boxes.filter((box) => !links.some((link) => link.to === box.id));
  for (const box of [...roots, ...[...boxes].sort(byY)]) if (left.has(box.id)) walk(box.id);
  return order;
};

const centro = (boxes: readonly ReadyPiece[]): string[] => {
  if (boxes.length === 0) return [];
  const xs = boxes.map((box) => box.x);
  const ys = boxes.map((box) => box.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  return [...boxes].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).map((box) => box.id);
};

export const CHAIN_ORDERS: Readonly<Record<ChainOrder, (boxes: readonly ReadyPiece[], links: readonly ReadyLink[]) => string[]>> = {
  flechas,
  arriba: (boxes) => [...boxes].sort(byY).map((box) => box.id),
  izquierda: (boxes) => [...boxes].sort(byX).map((box) => box.id),
  centro,
};

function findWay(links: readonly ReadyLink[], from: string, to: string, both: boolean): string[] | undefined {
  const seen = new Map<string, string | undefined>([[from, undefined]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    if (at === undefined) continue;
    if (at === to) {
      const path: string[] = [];
      let current: string | undefined = to;
      while (current !== undefined) {
        path.unshift(current);
        current = seen.get(current);
      }
      return path;
    }
    for (const link of links) {
      const steps: [string, string][] = both ? [[link.from, link.to], [link.to, link.from]] : [[link.from, link.to]];
      for (const [a, b] of steps) {
        if (a === at && !seen.has(b)) {
          seen.set(b, at);
          queue.push(b);
        }
      }
    }
  }
  return undefined;
}

export function way(links: readonly ReadyLink[], from: string, to: string): string[] {
  return findWay(links, from, to, false) ?? findWay(links, from, to, true) ?? [from];
}

/** The last box must start early enough for its effect to end inside the longest round. */
const EFFECT_ROOM_MS = 5000;

export function chain(drawing: ReadyDrawing, options: ChainOptions, texts: ReadyTexts): ReadyResult {
  const effect: ChainEffect = CHAIN_EFFECTS.find((name) => name === options.effect) ?? 'rebote';
  const order: ChainOrder = Object.hasOwn(CHAIN_ORDERS, options.order) ? options.order : 'flechas';
  const ids = CHAIN_ORDERS[order](drawing.pieces, drawing.links).slice(0, ACTIONS_MAX);
  if (ids.length === 0) return buildResult([]);
  const asked = Number.isFinite(options.gapMs) ? Math.max(0, Math.round(options.gapMs)) : 0;
  const gap = Math.min(asked, Math.floor((SCENE_MAX_MS - EFFECT_ROOM_MS) / Math.max(1, ids.length - 1)));
  const actions: Action[] = ids.map((id, i) =>
    effect === 'aparece'
      ? { do: 'show', on: [id], with: 'grow', overMs: 450, delayMs: i * gap }
      : playAction(effect, id, { delayMs: i * gap }),
  );
  const steps: AnimateStep[] = [{ label: texts.chain.step(texts.chain.effects[effect], texts.chain.orders[order]), holdMs: 1200, actions }];
  return buildResult(steps);
}
