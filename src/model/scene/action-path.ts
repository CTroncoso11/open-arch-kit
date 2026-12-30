import type { ActionPath } from 'oak-format/engine/model/scene/walk.js';

export const samePath = (a: ActionPath, b: ActionPath): boolean => a.length === b.length && a.every((n, i) => n === b[i]);
