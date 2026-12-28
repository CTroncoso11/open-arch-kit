import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { Cell, Cells } from 'oak-format/engine/model/data/types.js';
import { caseDataIn } from 'oak-format/engine/model/data/case-data.js';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import type { DataPlace } from 'oak-format/engine/model/data/scenario-rules.js';
import { isLookName } from 'oak-format/engine/model/look/rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { runUi, runUiAll } from '../../commands/run';
import { currentDefinitions, currentDoc } from '../../store/doc';
import type { ActionPlace } from '../canvas/player/action-tree';
import { runCalls } from '../canvas/player/edit-action';
import { casesIn, editPlace } from '../canvas/player/edited-case';
import { useAnimationPanel } from '../canvas/player/store';

/* The edits of the cases, each one through `scenario_edit` and one undo step. */

const COMMAND = 'scenario_edit';

/** A case as the panel shows it, also while it has no steps yet. */
export interface CaseInfo {
  id: string;
  title: string;
  expect?: string | number;
  data: Cells;
  steps: number;
}

export const casesOf = (doc: JsonObject | undefined): CaseInfo[] =>
  casesIn(doc).flatMap(({ id, title, expect, data, steps }) =>
    typeof id === 'string'
      ? [{ id, title: typeof title === 'string' ? title : id, ...(typeof expect === 'string' || typeof expect === 'number' ? { expect } : {}), data: caseDataIn({ data }).data ?? {}, steps: objects(steps).length }]
      : [],
  );

/** An id that no case has: `base-caida`, `base-caida-2`… */
export function freeId(base: string, taken: readonly string[]): string {
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** So that a name made of a text has room for its number. */
const NAME_CHARS = 30;

/** `Base caída` as the file names it; undefined when nothing of it can be a name. */
export function idFrom(title: string): string | undefined {
  const id = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return isLookName(id) ? id : undefined;
}

/** An id that nobody chose. */
const isGiven = (id: string): boolean => /^(?:caso|case)(?:-\d+)?$/.test(id);
const idsNow = (): string[] => casesOf(currentDoc()).map(({ id }) => id);

/** Opens the panel with the steps of a case. */
export function openCase(id: string): void {
  useAnimationPanel.getState().show('cases');
  editPlace({ kind: 'case', id });
}

/** Adds a case and opens it. `from`: with the steps of the animation, of another case or none. */
export function addCase(from: 'animation' | 'blank'): void {
  const t = casesPanelTexts().cases;
  const ids = idsNow();
  let n = ids.length + 1;
  while (ids.includes(`${t.newName}-${n}`)) n++;
  const id = `${t.newName}-${n}`;
  if (runUi(COMMAND, { action: from === 'animation' ? 'copy' : 'add', id, title: t.newTitle(n) }, { keepSelection: true }).changed) editPlace({ kind: 'case', id });
}

/** Its data go with its steps, which change them. */
export function copyCase({ id: of, title, expect }: CaseInfo, at: number): void {
  const args = { action: 'copy', of, id: freeId(of, idsNow()), title: casesPanelTexts().cases.copyTitle(title), at: at + 1 };
  runUi(COMMAND, { ...args, ...(expect === undefined ? {} : { expect }) }, { keepSelection: true });
}

/** The name of a case; while nobody chose its id, the id follows it, and the file reads well. */
export function nameCase(id: string, text: string): void {
  const title = text.trim();
  const own = isGiven(id) ? idFrom(title) : undefined;
  const to = own === undefined || own === id ? undefined : freeId(own, idsNow());
  runUiAll([{ name: COMMAND, args: { action: 'set', id, title: title || null } }, ...(to === undefined ? [] : [{ name: COMMAND, args: { action: 'rename', id, to } }])], { keepSelection: true });
}

/** `503` is a number, so `503 Sin servicio` answers it. */
export function readExpect(text: string): string | number | null {
  const word = text.trim();
  if (word === '') return null;
  return String(Number(word)) === word ? Number(word) : word;
}

export const expectOf = (id: string, text: string): boolean => runUi(COMMAND, { action: 'set', id, expect: readExpect(text) }, { keepSelection: true }).changed;

/** Makes the open case answer `text`: the packet that brings its answer changes for the one with that text, which is made when the file has none. */
export function answerWith({ step, path }: ActionPlace, text: string): boolean {
  const { packets = {} } = currentDefinitions() ?? NO_DEFINITIONS;
  const known = Object.entries(packets).find(([name, { label = name }]) => label.trim() === text)?.[0];
  const { newAnswer } = casesPanelTexts().cases;
  const packet = known ?? freeId(idFrom(`${newAnswer} ${text}`.slice(0, NAME_CHARS)) ?? newAnswer, Object.keys(packets));
  return runCalls([
    ...(known === undefined ? [{ name: 'packet_define', args: { action: 'set_packet', name: packet, packet: { label: text, color: 'amber' } } } as const] : []),
    { name: 'animation_edit', args: { action: 'update_action', step, path, changes: { packet } } },
  ]);
}

/** Something of the data of a case by their names, or nothing at all when none is left. */
const byName = <T>(entries: readonly (readonly [string, T])[]): Record<string, T> | null => (entries.length === 0 ? null : Object.fromEntries(entries));

/** A datum that is not here goes away with its place and its changes. */
export const setData = (id: string, entries: readonly (readonly [string, Cell])[]): boolean => runUi(COMMAND, { action: 'set', id, data: byName(entries) }, { keepSelection: true }).changed;
export const renameDatum = (id: string, name: string, to: string): boolean => runUi(COMMAND, { action: 'rename_datum', id, name, to }, { keepSelection: true }).changed;

/** Puts a datum on a box, in the packet or nowhere. */
export function placeDatum(id: string, data: readonly CaseDatum[], name: string, to: DataPlace | undefined): boolean {
  const seen = data.flatMap(({ name: other, place }) => {
    const now = other === name ? to : place;
    return now ? [[other, now] as const] : [];
  });
  return runUi(COMMAND, { action: 'set', id, seen: byName(seen) }, { keepSelection: true }).changed;
}

export const moveCase = (id: string, at: number): boolean => runUi(COMMAND, { action: 'move', id, at }, { keepSelection: true }).changed;
export const deleteCase = (id: string): boolean => runUi(COMMAND, { action: 'delete', id }, { keepSelection: true }).changed;
