import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { cornerOf } from 'oak-format/engine/render/geometry/paths.js';
import { stillOf } from 'oak-format/engine/scene/keys.js';
import { pointsBetween } from 'oak-format/engine/scene/join.js';
import { keyframesOf } from 'oak-format/engine/scene/keyframes.js';
import { channelOf, loopMoves, type Move } from 'oak-format/engine/scene/moves.js';
import { SHADOW_DETAILS } from 'oak-format/engine/model/look/table.js';
import { shadowValues, softOpacity } from 'oak-format/engine/scene/shadows.js';
import type { SceneProperty, SceneValue, SceneValues } from 'oak-format/engine/scene/types.js';

/* The small box that shows an animation in the editor: a group with a rectangle and a text. */

export const SAMPLE_SIZE = { width: 48, height: 28 } as const;
const LINE = '#3a332c';
/** How the box is before it moves, which is what the animation leaves out at its ends. */
const REST: SceneValues = { scale: 1, rotate: 0, x: 0, y: 0, opacity: 1, fill: '#fbf3ea', stroke: LINE, color: LINE, textColor: LINE, weight: 1.6, radius: 4, ...shadowValues({}), shadowColor: '#1e1a16' };

/** A detail of a shadow brings the soft one, as in a drawing. */
const restFor = (frames: MotionDefinition['frames']): SceneValues =>
  frames.every((frame) => frame.shadowOpacity === undefined) && frames.some((frame) => SHADOW_DETAILS.some((key) => frame[key] !== undefined)) ? { ...REST, shadowOpacity: softOpacity() } : REST;

type Seen = readonly (SceneValue | undefined)[];
interface Painted {
  /** Inside the element with the class; '' for the element itself. */
  part: '' | '>rect' | '>text';
  properties: readonly SceneProperty[];
  declaration: (seen: Seen) => string;
}

const fine = (size: number): number => Math.round(size * 1e4) / 1e4 || 0;
const SIZES = ['scale', 'scaleX', 'scaleY'] as const;
const one = (part: Painted['part'], property: SceneProperty, css: string, unit = ''): Painted => ({ part, properties: [property], declaration: ([value]) => `${css}:${String(value)}${unit}` });
const PAINTED: readonly Painted[] = [
  { part: '', properties: ['x', 'y'], declaration: ([x, y]) => `translate:${String(x)}px ${String(y)}px` },
  one('', 'scale', 'scale'),
  one('', 'rotate', 'rotate', 'deg'),
  one('', 'opacity', 'opacity'),
  { part: '', properties: ['blur', 'glow'], declaration: ([blur, glow]) => `filter:blur(${String(blur)}px) drop-shadow(0 0 ${Number(glow) / 2}px ${LINE})` },
  one('>rect', 'fill', 'fill'),
  one('>rect', 'color', 'stroke'),
  one('>rect', 'stroke', 'stroke'),
  one('>rect', 'weight', 'stroke-width'),
  { part: '>rect', properties: ['radius'], declaration: ([radius]) => `rx:${cornerOf({ radius: Number(radius) }, 0, SAMPLE_SIZE.width, SAMPLE_SIZE.height)}px` },
  {
    part: '>rect',
    properties: ['shadowColor', 'shadowX', 'shadowY', 'shadowBlur', 'shadowOpacity'],
    declaration: ([color, x, y, blur, opacity]) => `filter:drop-shadow(${String(x)}px ${String(y)}px ${Number(blur) / 2}px color-mix(in srgb,${String(color)} ${Math.round(Number(opacity) * 1000) / 10}%,transparent))`,
  },
  one('>text', 'textColor', 'fill'),
];

/** In place of `scale` when a side has its own. */
const SIDES: Painted = { part: '', properties: SIZES, declaration: ([both, x, y]) => `scale:${fine(Number(both) * Number(x))} ${fine(Number(both) * Number(y))}` };

/** The rules that play it without end in the element with this class. */
export function motionSampleCss({ durationMs, frames }: MotionDefinition, className: string): string {
  const start = restFor(frames);
  const found = new Map<SceneProperty, Move>(loopMoves({ frames, inTracks: [], periodMs: durationMs }, { role: 'node', rest: start }));
  const keyframes: string[] = [];
  const lists = new Map<Painted['part'], string[]>();
  const hasSides = found.has('scaleX') || found.has('scaleY');
  for (const { part, properties, declaration } of hasSides ? [...PAINTED.filter(({ properties: [first] }) => first !== 'scale'), SIDES] : PAINTED) {
    const rest = properties.map((property) => stillOf(start, property));
    const move = pointsBetween(properties.map((property) => found.get(property)), rest, declaration);
    if (!move) continue;
    const name = `${className}-${keyframes.length}`;
    keyframes.push(keyframesOf(name, channelOf(move, String)));
    lists.set(part, [...(lists.get(part) ?? []), `${name} ${durationMs}ms linear infinite both`]);
  }
  const rules = [...lists].map(([part, list]) => `.${className}${part}{${part === '' ? 'transform-box:fill-box;transform-origin:center;' : ''}animation:${list.join(',')}}`);
  return [...keyframes, ...rules].join('');
}
