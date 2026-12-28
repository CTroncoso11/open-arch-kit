import { contentKey, movedPairs, pairItems, sameJson } from '../model/list-pairs.js';
import { isObject } from 'oak-format/engine/model/model.js';
import type { Json, JsonObject } from './json-yjs.js';

/*
 * The actions of the steps are a tree without ids: an action that is put under another one, taken out of it or moved to
 * another step leaves one list and enters another. Merged list by list, that is one action deleted and a new one, and
 * what someone else did to it meanwhile is lost. This merges the whole tree when an action changed list.
 */

/** A step or an action, without what it holds; the root holds the steps. */
interface Twig {
  own: JsonObject;
  kids: Twig[];
  parent: Twig | undefined;
}

type Holds = 'steps' | 'actions' | 'then';
const UNDER: Readonly<Record<Holds, Holds>> = { steps: 'actions', actions: 'then', then: 'then' };

const isObjects = (v: Json | undefined): v is JsonObject[] => Array.isArray(v) && v.every(isObject);

/** The tree of a list, or undefined when it holds something that is not a step or an action. */
function grow(list: Json, holds: Holds = 'steps', own: JsonObject = {}): Twig | undefined {
  if (!isObjects(list)) return undefined;
  const twig: Twig = { own, kids: [], parent: undefined };
  const under = UNDER[holds];
  for (const { [under]: held = [], ...rest } of list) {
    const kid = grow(held, under, rest);
    if (!kid) return undefined;
    kid.parent = twig;
    twig.kids.push(kid);
  }
  return twig;
}

const listOf = (twig: Twig, holds: Holds = 'steps'): JsonObject[] => {
  const under = UNDER[holds];
  return twig.kids.map((kid) => (kid.kids.length > 0 ? { ...kid.own, [under]: listOf(kid, under) } : kid.own));
};
const isStep = (twig: Twig): boolean => twig.parent !== undefined && twig.parent.parent === undefined;
const below = (twig: Twig): Twig[] => twig.kids.flatMap((kid) => [kid, ...below(kid)]);

interface Pairs {
  /** Which twig of the other tree each twig of the base is now. */
  to: Map<Twig, Twig>;
  /** Those that changed place in their list. */
  moved: Set<Twig>;
}

function pairTrees(base: Twig, other: Twig): Pairs {
  const to = new Map<Twig, Twig>();
  const moved = new Set<Twig>();
  const lost: Twig[] = [];
  const fresh = new Set<Twig>();

  const [inBase, inOther] = [base, other].map((tree) => new Set(below(tree).map(({ own }) => contentKey(own))));
  /** Two different actions of which one is, just as it was, somewhere in the other tree: then they are not one that was edited. */
  const areTwo = (a: Twig, b: Twig): boolean => !isStep(a) && !sameJson(a.own, b.own) && Boolean(inOther?.has(contentKey(a.own)) || inBase?.has(contentKey(b.own)));

  const pair = (a: Twig, b: Twig): void => {
    to.set(a, b);
    const holds = a.parent === undefined ? 'steps' : isStep(a) ? 'actions' : 'then';
    const pairs = pairItems(listOf(a, holds), listOf(b, holds));
    const found = new Set<Twig>();
    a.kids.forEach((kid, i) => {
      const twin = b.kids[pairs.to[i] ?? -1];
      if (!twin || areTwo(kid, twin)) {
        lost.push(kid, ...below(kid));
        return;
      }
      found.add(twin);
      pair(kid, twin);
      if (pairs.moved.has(i)) moved.add(kid);
    });
    for (const kid of b.kids) if (!found.has(kid)) for (const twig of [kid, ...below(kid)]) fresh.add(twig);
  };
  pair(base, other);

  const actions = lost.filter((twig) => !isStep(twig));
  const match = (a: Twig, b: Twig): void => {
    to.set(a, b);
    fresh.delete(b);
  };
  const equal = new Map<string, Twig[]>();
  for (const b of fresh) if (!isStep(b)) equal.set(contentKey(b.own), [...(equal.get(contentKey(b.own)) ?? []), b]);
  for (const a of actions) {
    const twins = (equal.get(contentKey(a.own)) ?? []).filter((b) => fresh.has(b));
    const twin = twins.find((b) => a.parent && to.get(a.parent) === b.parent) ?? twins[0];
    if (twin) match(a, twin);
  }
  const left = actions.filter((a) => !to.has(a));
  const free = [...fresh].filter((b) => !isStep(b));
  const [olds, news] = [left, free].map((twigs) => twigs.map(({ own }) => own));
  for (const [a, b] of movedPairs(olds ?? [], news ?? [], [...left.keys()], [...free.keys()])) {
    const [old, now] = [left[a], free[b]];
    if (old && now) match(old, now);
  }
  return { to, moved };
}

const changedList = ({ to }: Pairs): boolean => [...to].some(([a, b]) => a.parent !== undefined && to.get(a.parent) !== b.parent);

function takeOut(twig: Twig): void {
  const kids = twig.parent?.kids;
  if (kids) kids.splice(kids.indexOf(twig), 1);
  twig.parent = undefined;
}

const holdsTwig = (outer: Twig, inner: Twig): boolean => {
  for (let at: Twig | undefined = inner; at; at = at.parent) if (at === outer) return true;
  return false;
};

const holdsActions = (steps: Json[]): boolean => steps.some((step) => isObject(step) && step.actions !== undefined);

/** Many more than a diagram takes: a file with more does not read, and comparing them all would take long. */
const MOST_TWIGS = 1000;

/** `live` with the changes of the person who turned `base` into `next`; `isStep` says what is merged. */
export type MergeOwn = (base: JsonObject, next: JsonObject, live: JsonObject, isStep: boolean) => JsonObject;

/**
 * The live steps with what changed from `base` to `next`, or undefined when no action changed list, which the merge of
 * lists does better. As in that merge, what someone else deleted stays deleted. Of two people who put the same action
 * in two places the last one wins, if they saw each other: at the same time each one makes a new one for Yjs, and both
 * stay. What a deleted action or step held and someone else kept takes its place.
 */
export function mergeStepTrees(base: Json[], next: Json[], live: Json[], mergeOwn: MergeOwn): JsonObject[] | undefined {
  if (![base, next, live].some(holdsActions)) return undefined;
  const [from, mineTree, liveTree] = [grow(base), grow(next), grow(live)];
  if (!from || !mineTree || !liveTree || [from, mineTree, liveTree].some((tree) => below(tree).length > MOST_TWIGS)) return undefined;
  const mine = pairTrees(from, mineTree);
  const theirs = pairTrees(from, liveTree);
  if (!changedList(mine) && !changedList(theirs)) return undefined;

  for (const [twig, now] of mine.to) {
    const there = theirs.to.get(twig);
    if (there && twig.parent && !sameJson(twig.own, now.own)) there.own = mergeOwn(twig.own, now.own, there.own, isStep(twig));
  }

  const before = new Map([...mine.to].map(([a, b]) => [b, a]));
  /** `home` is where the live tree has `twig`, when it still does. */
  const settle = (twig: Twig, home: Twig | undefined): void => {
    let previous: Twig | undefined;
    for (const kid of twig.kids) {
      const old = before.get(kid);
      const there: Twig | undefined = old ? theirs.to.get(old) : home && { own: kid.own, kids: [], parent: undefined };
      const isPlaced = !old || mine.moved.has(old) || (old.parent && mine.to.get(old.parent)) !== twig;
      if (there && home && isPlaced && !holdsTwig(there, home)) {
        takeOut(there);
        there.parent = home;
        home.kids.splice(previous ? home.kids.indexOf(previous) + 1 : 0, 0, there);
      }
      if (there && there.parent === home) previous = there;
      settle(kid, there);
    }
  };
  settle(mineTree, liveTree);

  const kept = new Set([...mine.to.keys()].flatMap((twig) => theirs.to.get(twig) ?? []));
  const gone = new Set(below(from).flatMap((twig) => (mine.to.has(twig) ? [] : (theirs.to.get(twig) ?? []))));
  /** `isLost`: it is inside something deleted, so it stays only when it was already somewhere else for who deleted that. */
  const write = (twig: Twig, holds: Holds, isLost: boolean): JsonObject[] => {
    const under = UNDER[holds];
    const isOut = gone.has(twig) || (isLost && !kept.has(twig));
    const held = twig.kids.flatMap((kid) => write(kid, under, isOut));
    if (isOut && (holds !== 'steps' || held.length === 0)) return held;
    return [held.length > 0 ? { ...twig.own, [under]: held } : twig.own];
  };
  return liveTree.kids.flatMap((step) => write(step, 'steps', false));
}

/** Where a step (`[2]`) or an action (`[2, 0, 1]`: the second one that waits for the first of the third step) is. */
export type TwigPlace = readonly number[];

const placed = (twig: Twig, at: TwigPlace = []): [Twig, TwigPlace][] => twig.kids.flatMap((kid, i) => [[kid, [...at, i]] as [Twig, TwigPlace], ...placed(kid, [...at, i])]);

/** Where each step and action of `base` that is still there is in `other`. */
export function pairedPlaces(base: Json[], other: Json[]): { from: TwigPlace; to: TwigPlace }[] {
  const [a, b] = [grow(base), grow(other)];
  if (!a || !b || [a, b].some((tree) => below(tree).length > MOST_TWIGS)) return [];
  const { to } = pairTrees(a, b);
  const places = new Map(placed(b));
  return placed(a).flatMap(([twig, from]) => {
    const now = to.get(twig);
    const place = now && places.get(now);
    return place ? [{ from, to: place }] : [];
  });
}
