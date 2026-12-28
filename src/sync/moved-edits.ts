import { contentKey, movedPairs, sameJson } from '../model/list-pairs.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { Json, JsonObject, YArrayLike, YMapLike } from './json-yjs.js';
import { namedMemory } from './moved-names.js';
import { owed, without, type Change } from './owed.js';
import { isOrdered, withoutEmptyContainers, type Place } from './places.js';
import { isByOther, isDeleted, parentOf } from './yjs-item.js';

/*
 * An action or a step that someone moves is, for Yjs, one that is deleted and a new one with what it had: what another
 * person changes in the old one at the same time, without seeing the move, goes with it. So each copy of a document
 * remembers what it changed in them, and does it again in the new one when the old one is gone.
 */

type Moving = 'step' | 'action';
/** The list that each one holds. */
const HELD: Readonly<Record<Moving, string>> = { step: 'actions', action: 'then' };
const isMoving = (place: Place): place is Moving => place in HELD;

/** What it said last is what counts of the change. */
interface Edit extends Change {
  place: Moving;
  /** What it said when it was edited: whoever moves it without seeing any change since makes one that says this. */
  first: JsonObject;
  /** What was put in it that before was somewhere else: when it goes, only that goes back to the document. */
  brought: readonly JsonObject[];
  /** How many looks ago it was taken away. */
  gone: number;
}

interface Memory {
  edits: Map<YMapLike, Edit>;
  /** The steps and actions there were at the last look, and what they said without what they hold, as a text. A move makes one that is not here. */
  known: ReadonlyMap<YMapLike, string>;
}

/** The last edits are the ones that a move by someone else can miss. */
const MOST_EDITS = 200;
/** The new one can come later than the old one goes, when what holds it was lost to another merge and its author puts it back. */
const MOST_LOOKS = 8;
/** With more new ones than this, nobody moved an action: the list was written again. */
const MOST_FRESH = 1000;

interface Tools {
  isMap: (value: unknown) => value is YMapLike;
  isArray: (value: unknown) => value is YArrayLike;
  toJson: (map: YMapLike) => JsonObject;
  build: (value: Json) => unknown;
  /** Does to `map` what changed from `from` to `to`. */
  change: (map: YMapLike, from: JsonObject, to: JsonObject, place: Place) => void;
  idOf: (item: unknown) => string | undefined;
}

export interface EditMemory {
  /** Runs `write`, which changes the document of `root` from what `base` says, and remembers the edits that it `note`s. */
  during(root: YMapLike, base: JsonObject, write: () => void): void;
  /** Runs `write`, which changes something else. */
  aside<T>(write: () => T): T;
  /** Call it before changing an item of a list. */
  note(item: YMapLike, place: Place): void;
  /** Whether someone else took away something that was edited here. */
  hasLost(root: YMapLike): boolean;
  /** Does the lost edits again, where the things are now, and says whether it wrote; call it inside a transaction. */
  giveBack(root: YMapLike): boolean;
}

const listAt = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : []);
const heldBy = (item: JsonObject, place: Moving): JsonObject[] => listAt(item[HELD[place]]).filter(isObject);
const isEmpty = (item: JsonObject): boolean => Object.keys(item).length === 0;
function ownOf(item: JsonObject, place: Moving): JsonObject {
  const { [HELD[place]]: _held, ...rest } = item;
  return rest;
}

/** The actions of a document, each one without what is under it, as texts. */
function actionTexts(doc: JsonObject): Set<string> {
  const under = (item: JsonObject, place: Moving): string[] => heldBy(item, place).flatMap((action) => [contentKey(ownOf(action, 'action')), ...under(action, 'action')]);
  const diagrams = [doc, ...listAt(doc.pages).flatMap((page) => (isObject(page) && isObject(page.diagram) ? [page.diagram] : []))];
  const played = ({ animate, scenarios, taps }: JsonObject): JsonObject[] => [...[animate, ...listAt(scenarios)].flatMap((scene) => (isObject(scene) ? objects(scene.steps) : [])), ...objects(taps)];
  return new Set(diagrams.flatMap(played).flatMap((holder) => under(holder, 'step')));
}

export function editMemory({ isMap, isArray, toJson, build, change, idOf }: Tools): EditMemory {
  const memories = new WeakMap<YMapLike, Memory>();
  let writing: { root: YMapLike; edits: Memory['edits']; touched: Set<YMapLike> } | undefined;

  const read = (map: YMapLike, place: Place): JsonObject => withoutEmptyContainers(toJson(map), place);
  const named = namedMemory({ mapsOf: (list) => mapsOf(list), read, change, idOf });
  const mapsOf = (list: unknown): YMapLike[] => (isArray(list) ? list.toArray().filter(isMap) : []);
  const within = (maps: YMapLike[], place: Moving): [YMapLike, Moving][] => maps.flatMap((map) => [[map, place], ...within(mapsOf(map.get(HELD[place])), 'action')]);

  /** Every step and action of the document. */
  function everyone(root: YMapLike): [YMapLike, Moving][] {
    const diagrams = [root, ...mapsOf(root.get('pages')).map((page) => page.get('diagram'))].filter(isMap);
    return diagrams.flatMap((diagram) => {
      const scenes = [diagram.get('animate'), ...mapsOf(diagram.get('scenarios'))].filter(isMap);
      return [...scenes.flatMap((scene) => within(mapsOf(scene.get('steps')), 'step')), ...mapsOf(diagram.get('taps')).flatMap((tap) => within(mapsOf(tap.get('actions')), 'action'))];
    });
  }

  const sayings = (map: YMapLike, place: Moving): JsonObject => ownOf(read(map, place), place);

  const remember = (root: YMapLike, edits: Memory['edits']): void => {
    if (edits.size === 0) memories.delete(root);
    else memories.set(root, { edits, known: new Map(everyone(root).map(([map, place]) => [map, contentKey(sayings(map, place))])) });
  };

  /**
   * Where each lost thing is now, among what someone else put in the document: one that says the same, with the edit or
   * without it, or else the most alike of the new ones, because whoever moved it can have changed it too. A new one that
   * says what another one said before is that other one.
   */
  function movedTo(lost: readonly [YMapLike, Edit][], all: readonly [YMapLike, Moving][], known: Memory['known']): Map<YMapLike, YMapLike> {
    const homes = new Map<YMapLike, YMapLike>();
    // One that was here and says something else can also be it: whoever moves several can write one over another.
    const found = all.map(([map, place]) => ({ map, place, says: sayings(map, place), isNew: !known.has(map) })).filter(({ map, says, isNew }) => (isNew ? isByOther(map) : known.get(map) !== contentKey(says)));
    if (found.length > MOST_FRESH) return homes;
    const said = new Set(known.values());
    for (const [map, { place, first, before, after }] of lost) {
      const texts = [after, before, first].map((was) => ownOf(was, place));
      const same = texts.flatMap((was) => found.find((one) => one.place === place && sameJson(one.says, was)) ?? [])[0];
      if (same) homes.set(map, same.map);
    }
    const taken = new Set(homes.values());
    for (const place of ['step', 'action'] as const) {
      const olds = lost.flatMap(([map, edit]) => (edit.place === place && !homes.has(map) ? [{ map, says: ownOf(edit.before, place) }] : [])).filter(({ says }) => !isEmpty(says));
      const news = found.filter((one) => one.isNew && one.place === place && !taken.has(one.map) && !isEmpty(one.says) && !said.has(contentKey(one.says)));
      for (const [a, b] of movedPairs(olds.map(({ says }) => says), news.map(({ says }) => says), [...olds.keys()], [...news.keys()])) {
        const [old, now] = [olds[a], news[b]];
        if (old && now) homes.set(old.map, now.map);
      }
    }
    return homes;
  }

  /** The nearest list that is still in the document of those that `map` was in. */
  function listAround(map: YMapLike): YArrayLike | undefined {
    let list = parentOf(map);
    while (list && isDeleted(list)) {
      const holder = parentOf(list);
      list = holder && parentOf(holder);
    }
    return isArray(list) ? list : undefined;
  }

  /** What was put in `map`, which someone else deleted, goes where `map` was, unless it is somewhere else too. */
  function rescue(root: YMapLike, map: YMapLike, { place, brought, after }: Edit): JsonObject[] {
    const list = brought.length > 0 ? listAround(map) : undefined;
    if (!list) return [];
    const there = new Set(everyone(root).map(([other, at]) => contentKey(ownOf(read(other, at), at))));
    const texts = new Set(brought.map(contentKey));
    const saved = heldBy(after, place).filter((action) => {
      const text = contentKey(ownOf(action, 'action'));
      return texts.has(text) && !there.has(text);
    });
    const holder = parentOf(list);
    const holds = isMap(holder) ? ['steps', 'actions', 'then'].find((key) => holder.get(key) === list) : undefined;
    // The scenario or the tap that had it is gone too.
    if (holds === undefined) return [];
    const isSteps = holds === 'steps';
    if (saved.length > 0) list.insert(list.length, (isSteps ? [{ actions: saved }] : saved).map(build));
    return saved;
  }

  const hasLostAction = (root: YMapLike): boolean => [...(memories.get(root)?.edits.keys() ?? [])].some(isDeleted);

  function giveBackActions(root: YMapLike): boolean {
    const memory = memories.get(root);
    if (!memory) return false;
    let isWritten = false;
    const edits: Memory['edits'] = new Map();
    const homes = movedTo([...memory.edits].filter(([map]) => isDeleted(map)), hasLostAction(root) ? everyone(root) : [], memory.known);
    for (const [map, edit] of memory.edits) {
      const { place, gone } = edit;
      if (!isDeleted(map)) {
        const after = read(map, place);
        const before = without(edit, after);
        if (!sameJson(before, after)) edits.set(map, { ...edit, before, after });
        continue;
      }
      const home = homes.get(map);
      if (!home) {
        const saved = rescue(root, map, edit);
        if (saved.length > 0) isWritten = true;
        const after = { ...edit.after, [HELD[place]]: heldBy(edit.after, place).filter((action) => !saved.includes(action)) };
        if (gone < MOST_LOOKS) edits.set(map, { ...edit, after, brought: [], gone: gone + 1 });
        continue;
      }
      const before = read(home, place);
      const lost = owed(edit.before, edit.after, before, place);
      if (!lost) continue;
      change(home, ...lost, place);
      isWritten = true;
      edits.set(home, { place, first: before, before, after: read(home, place), brought: [], gone: 0 });
    }
    remember(root, edits);
    return isWritten;
  }

  /** The steps first: what is in one that moved with its scenario is then not lost any more. */
  function giveBack(root: YMapLike): boolean {
    const isWritten = giveBackActions(root);
    return named.giveBack(root) || isWritten;
  }

  return {
    hasLost: (root) => hasLostAction(root) || named.hasLost(root),
    giveBack,
    during(root, base, write) {
      giveBack(root);
      const edits: Memory['edits'] = new Map(memories.get(root)?.edits);
      const touched = new Set<YMapLike>();
      writing = { root, edits, touched };
      try {
        write();
      } finally {
        writing = undefined;
      }
      named.settle(root);
      const old = touched.size > 0 ? actionTexts(base) : undefined;
      for (const map of touched) {
        const edit = edits.get(map);
        if (!edit) continue;
        const { place, before } = edit;
        const after = read(map, place);
        const had = new Set(heldBy(before, place).map((action) => contentKey(ownOf(action, 'action'))));
        const added = heldBy(after, place).map((action) => ownOf(action, 'action')).filter((action) => !had.has(contentKey(action)));
        const brought = [...edit.brought, ...added.filter((action) => old?.has(contentKey(action)))];
        if (isDeleted(map)) edits.delete(map);
        else edits.set(map, { ...edit, after, brought });
      }
      for (const map of [...edits.keys()].slice(0, Math.max(0, edits.size - MOST_EDITS))) edits.delete(map);
      remember(root, edits);
    },
    aside(write) {
      const outer = writing;
      writing = undefined;
      try {
        return write();
      } finally {
        writing = outer;
      }
    },
    note(item, place) {
      if (writing && isOrdered(place)) named.note(writing.root, item, place);
      if (!writing || !isMoving(place)) return;
      writing.touched.add(item);
      if (writing.edits.has(item)) return;
      const before = read(item, place);
      writing.edits.set(item, { place, first: before, before, after: before, brought: [], gone: 0 });
    },
  };
}
