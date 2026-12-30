import { useMemo } from 'react';
import { create } from 'zustand';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { caseDataIn, dataIn, type CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { currentDoc, useDoc, useParsedDoc } from '../../../store/doc';
import { useAnimationPanel } from './store';
import type { CaseKey } from '../../../../../src/model/animation.ts';

/*
 * The steps that the panel, the timeline and the canvas show: those of the animation of the diagram, those of the case
 * that is open, or the only one of a tap. Everything reads them from here, so one editor is enough for all of them.
 */

/** A case by its id, or a tap by the piece that a person touches. */
export interface EditedPlace {
  kind: 'case' | 'tap';
  id: string;
}

interface Edited {
  /** Undefined for the animation of the diagram. */
  place: EditedPlace | undefined;
  /** Where it was in the list and how many there were, to find it again when its id changes. */
  at: number;
  count: number;
}

const NONE: Edited = { place: undefined, at: -1, count: 0 };
export const useEdited = create<Edited>()(() => NONE);
export const useEditedPlace = (): EditedPlace | undefined => useEdited((s) => s.place);
export const editedPlace = (): EditedPlace | undefined => useEdited.getState().place;

export const casesIn = (doc: JsonObject | undefined): JsonObject[] => objects(doc?.scenarios);
export const tapsIn = (doc: JsonObject | undefined): JsonObject[] => objects(doc?.taps);

/** The list that holds what is edited, and where in it. */
function lookUp(doc: JsonObject | undefined, { kind, id }: EditedPlace): { list: JsonObject[]; key: CaseKey; at: number } {
  const [list, key] = kind === 'case' ? ([casesIn(doc), 'id'] as const) : ([tapsIn(doc), 'on'] as const);
  return { list, key, at: list.findIndex((item) => item[key] === id) };
}

/** Opens the steps of a case or of a tap, or goes back to those of the animation. */
export function editPlace(place: EditedPlace | undefined): void {
  if (!place) {
    if (editedPlace()) useEdited.setState(NONE);
    return;
  }
  const { list, at } = lookUp(currentDoc(), place);
  useEdited.setState({ place, at, count: list.length });
}

/** Opens the panel with the actions of a tap. */
export function editTap(on: string): void {
  useAnimationPanel.getState().show('cases');
  editPlace({ kind: 'tap', id: on });
}

const listOr = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : []);

/** What plays once, with the data that are well written of a case. */
function blockWith(steps: Json[], found: JsonObject = {}): JsonObject {
  const { data, seen } = caseDataIn(found);
  const places = Object.entries(seen ?? {}).map(([name, { on }]): [string, Json] => [name, on === undefined ? { travels: true } : { on }]);
  return { preset: 'scene', loop: false, steps, ...(data ? { data } : {}), ...(places.length > 0 ? { seen: Object.fromEntries(places) } : {}) };
}

/** The only step of a tap, one block for each version of the tap: who follows the steps knows a list by its identity. */
const tapBlocks = new WeakMap<JsonObject, JsonObject>();
function blockOf({ kind }: EditedPlace, found: JsonObject): JsonObject {
  if (kind === 'case') return blockWith(listOr(found.steps), found);
  const known = tapBlocks.get(found) ?? blockWith([{ actions: listOr(found.actions) }]);
  tapBlocks.set(found, known);
  return known;
}

/** The `animate` block of the steps on screen. A case that is gone has none: never those of the animation in its place. */
export function animateIn(doc: JsonObject | undefined, place: EditedPlace | undefined): Json | undefined {
  if (!place) return doc?.animate;
  const { list, at } = lookUp(doc, place);
  const found = list[at];
  return found && blockOf(place, found);
}

const NO_DATA: readonly CaseDatum[] = [];
/** The data that the steps on screen can change: those of the open case. A tap can change those of any case, and the animation none. */
export function dataOf(doc: JsonObject | undefined, place: EditedPlace | undefined): readonly CaseDatum[] {
  if (!doc || !place) return NO_DATA;
  if (place.kind === 'case') return dataIn(doc, place.id);
  const all = casesIn(doc).flatMap(({ id }) => (typeof id === 'string' ? dataIn(doc, id) : []));
  return [...new Map(all.map((datum) => [datum.name, datum])).values()];
}

export const currentAnimate = (): Json | undefined => animateIn(currentDoc(), editedPlace());

export function useAnimate(): Json | undefined {
  const doc = useParsedDoc();
  const place = useEditedPlace();
  return useMemo(() => animateIn(doc, place), [doc, place]);
}

/** The diagram with the steps on screen as its animation, to draw them and to count their time. */
export function withEditedSteps<T extends JsonObject>(doc: T, place: EditedPlace | undefined): T {
  const animate = place && animateIn(doc, place);
  return isObject(animate) ? { ...doc, animate } : doc;
}

useDoc.subscribe((s, prev) => {
  const { place, at, count } = useEdited.getState();
  if (!place) return;
  if (s.file !== prev.file || s.page !== prev.page) return editPlace(undefined);
  const doc = s.text === prev.text ? undefined : currentDoc();
  if (!doc) return;
  const { list, key, at: now } = lookUp(doc, place);
  if (now >= 0) {
    if (now !== at || list.length !== count) useEdited.setState({ at: now, count: list.length });
    return;
  }
  // The same place with another id is the same case with a new name, also when that is undone.
  const renamed = list.length === count ? list[at]?.[key] : undefined;
  editPlace(typeof renamed === 'string' ? { ...place, id: renamed } : undefined);
});
useAnimationPanel.subscribe((s) => {
  if (!s.open || s.tab !== 'cases') editPlace(undefined);
});
