import { sceneDiffTexts } from '../i18n/scene-diff.js';
import { stepsOf } from './animation.js';
import { pairItems, sameJson } from './list-pairs.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';

/** What changed of the movement of a diagram: its steps, and the names of what they and the pieces use. */
export interface AnimationDiff {
  added: number;
  removed: number;
  /** Steps that show, do or say something else, or that go in another place. */
  changed: number;
  /** Something of the whole animation, such as how it plays. */
  settings: boolean;
  motions: string[];
  packets: string[];
  icons: string[];
  /** Those of the three lists that were not there before, and those that are not there any more. */
  fresh: Named;
  gone: Named;
}

const LISTS = ['motions', 'packets', 'icons'] as const;
type Named = Record<(typeof LISTS)[number], number>;

const namedIn = (doc: JsonObject, key: keyof Named): JsonObject => {
  const list = doc[key];
  return isObject(list) ? list : {};
};

function changedNames(before: JsonObject, after: JsonObject, key: keyof Named): string[] {
  const [old, now] = [namedIn(before, key), namedIn(after, key)];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((name) => !Object.hasOwn(old, name) || !Object.hasOwn(now, name) || !sameJson(old[name], now[name]));
}

/** How many of each list of `doc` are not in `other`. */
function onlyIn(doc: JsonObject, other: JsonObject): Named {
  const count = (key: keyof Named): number => Object.keys(namedIn(doc, key)).filter((name) => !Object.hasOwn(namedIn(other, key), name)).length;
  return { motions: count('motions'), packets: count('packets'), icons: count('icons') };
}

/** Without steps, being there is what says that it plays by itself. */
const settingsOf = ({ animate }: JsonObject): unknown => {
  if (!isObject(animate)) return animate;
  const { steps, ...rest } = animate;
  return steps === undefined || Object.keys(rest).length > 0 ? rest : undefined;
};

/** Undefined when nothing of it changed. */
export function diffAnimation(before: ResolvedDoc, after: ResolvedDoc): AnimationDiff | undefined {
  const [old, now] = [stepsOf(before), stepsOf(after)];
  const { to, moved } = pairItems(old, now);
  const kept = to.filter((at) => at >= 0).length;
  const diff: AnimationDiff = {
    added: now.length - kept,
    removed: old.length - kept,
    changed: old.filter((step, i) => (to[i] ?? -1) >= 0 && (moved.has(i) || !sameJson(step, now[to[i] ?? -1]))).length,
    settings: !sameJson(settingsOf(before), settingsOf(after)),
    motions: changedNames(before, after, 'motions'),
    packets: changedNames(before, after, 'packets'),
    icons: changedNames(before, after, 'icons'),
    fresh: onlyIn(after, before),
    gone: onlyIn(before, after),
  };
  const isSame = diff.added + diff.removed + diff.changed + diff.motions.length + diff.packets.length + diff.icons.length === 0 && !diff.settings;
  return isSame ? undefined : diff;
}

/** It in one line: «animación: 2 pasos cambian, 1 paquete de datos nuevo». */
export const animationSummary = (diff: AnimationDiff): string => sceneDiffTexts().animation(animationWords(diff).map(({ text }) => text).join(', '));

/** The names of what the steps use, which say little to who did not write them. */
export function animationNames(diff: AnimationDiff): string[] {
  const t = sceneDiffTexts();
  return LISTS.flatMap((key) => (diff[key].length > 0 ? [t[key](diff[key])] : []));
}

export interface AnimationWord {
  status: 'added' | 'removed' | 'changed';
  text: string;
}

/** The same for a person: how many steps and packets come, go or change, without the names. */
export function animationWords(diff: AnimationDiff): AnimationWord[] {
  const t = sceneDiffTexts().words;
  const listed = LISTS.flatMap((key) => {
    const [added, removed] = [diff.fresh[key], diff.gone[key]];
    return [
      { status: 'added', count: added, say: t[key] },
      { status: 'removed', count: removed, say: t[key] },
      { status: 'changed', count: diff[key].length - added - removed, say: t[key] },
    ] as const;
  });
  const steps = (['added', 'removed', 'changed'] as const).map((status) => ({ status, count: diff[status], say: t.steps }));
  return [
    ...[...steps, ...listed].flatMap(({ status, count, say }) => (count > 0 ? [{ status, text: say[status](count) }] : [])),
    ...(diff.settings ? [{ status: 'changed' as const, text: t.settings }] : []),
  ];
}
