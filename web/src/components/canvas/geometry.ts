import type { Point } from 'oak-format/engine/model/model.js';

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
