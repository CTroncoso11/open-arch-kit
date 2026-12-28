import { edgeKey, runCommands, type CommandCall } from '../../../../src/commands/index.ts';
import { readyTexts } from '../../../../src/i18n/ready.ts';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import { stepsOf } from '../../../../src/model/animation.ts';
import { isObject, type Box, type JsonObject } from 'oak-format/engine/model/model.js';
import { graphKind, pinAll } from 'oak-format/engine/model/ops.js';
import { activePage, editView, isPagesDoc, viewOf } from 'oak-format/engine/model/pages.js';
import {
  CHAIN_EFFECTS,
  READY_CASES,
  READY_MOTIONS,
  READY_SCENES,
  isMissing,
  suggestRoles,
  type ChainEffect,
  type ChainOrder,
  type MotionSuit,
  type ReadyDrawing,
  type ReadyKnob,
  type ReadyRole,
  type ReadyRoles,
} from '../../../../src/model/scene/ready/index.ts';
import type { SourceText } from '../../export/variant';
import { stripExtension } from '../../spec/codec';

/* The ready pieces that the gallery shows, and what each one would do in the open diagram. Only `ready_apply` writes them. */

const t = readyPanelTexts();
const texts = readyTexts();

export const READY_GROUPS = ['motion', 'scene', 'chain', 'case'] as const;
export type ReadyGroup = (typeof READY_GROUPS)[number];
export const READY_PLACES = ['append', 'replace', 'scenario'] as const;
export type ReadyPlace = (typeof READY_PLACES)[number];
export type ReadyOrder = ChainOrder;
export const READY_ORDERS = (Object.keys(texts.chain.orders) as ReadyOrder[]).map((value) => ({ value, label: texts.chain.orders[value] }));

export interface ReadyPick {
  kind: ReadyGroup;
  id: string;
}

export interface ReadyItem extends ReadyPick {
  name: string;
  about: string;
  roles: readonly ReadyRole[];
  suits?: MotionSuit;
  knob?: ReadyKnob & { label: string; step: number; unit?: string };
}

const named = <T>(names: Readonly<Record<string, T>>, id: string): T | undefined => (Object.hasOwn(names, id) ? names[id] : undefined);
const GAP = { min: 40, max: 400, start: 160, step: 20, unit: 'ms', label: t.gap } as const;

const MOTIONS: readonly ReadyItem[] = Object.entries(READY_MOTIONS).flatMap(([id, { hidden, suits }]) => {
  const own = named(texts.motions, id);
  return hidden ? [] : [{ kind: 'motion', id, name: own?.name ?? id, about: own?.about ?? '', roles: [], suits }];
});
const SCENES: readonly ReadyItem[] = READY_SCENES.map(({ id, roles }) => ({ kind: 'scene', id, roles, name: named(texts.scenes, id)?.name ?? id, about: named(texts.scenes, id)?.about ?? '' }));
const CHAINS: readonly ReadyItem[] = CHAIN_EFFECTS.map((id) => ({ kind: 'chain', id, roles: [], name: texts.chain.effects[id], about: t.effects[id], knob: GAP }));
const CASES: readonly ReadyItem[] = READY_CASES.map(({ id, roles, knob }) => {
  const own = named(texts.cases, id);
  return { kind: 'case', id, roles, name: own?.name ?? id, about: own?.about ?? '', ...(knob && own ? { knob: { ...knob, label: own.knob, step: 1 } } : {}) };
});

export const READY_ITEMS: Readonly<Record<ReadyGroup, readonly ReadyItem[]>> = { motion: MOTIONS, scene: SCENES, chain: CHAINS, case: CASES };
export const itemOf = (picked: ReadyPick | undefined): ReadyItem | undefined => picked && READY_ITEMS[picked.kind].find(({ id }) => id === picked.id);
export const roleName = (id: string): string => named(t.roles, id) ?? id;

/** The box of each role: the ones that a person chose, and a guess for the rest. */
export function rolesIn(drawing: ReadyDrawing, { id, roles }: ReadyItem, chosen: ReadyRoles): ReadyRoles {
  const own = Object.fromEntries(Object.entries(chosen).filter(([role, piece]) => roles.some((r) => r.id === role) && drawing.pieces.some((p) => p.id === piece)));
  const taken = new Set(Object.values(own));
  const open = roles.filter((role) => !role.optional && !Object.hasOwn(own, role.id));
  return { ...suggestRoles({ ...drawing, pieces: drawing.pieces.filter((piece) => !taken.has(piece.id)) }, { id, roles: open }), ...own };
}

/** Gives a box to a role. Who had that box takes the one that this role leaves. */
export function withRole(roles: ReadyRoles, role: string, piece: string): ReadyRoles {
  const before = roles[role];
  const next = Object.entries(roles).flatMap(([id, had]) => (id === role || had !== piece ? [[id, had]] : before === undefined ? [] : [[id, before]]));
  return { ...Object.fromEntries(next), [role]: piece };
}

/** The box where something of its own would happen, for a motion that has no piece yet. */
export const guessedPiece = (drawing: ReadyDrawing): string | undefined => suggestRoles(drawing, { id: 'motion', roles: [{ id: 'where' }] }).where;

export interface ReadyChoice {
  roles: ReadyRoles;
  targets: readonly string[];
  knob: number | undefined;
  order: ReadyOrder;
}

/** What `ready_apply` takes for a choice, without the place where it goes. */
export function argsFor(item: ReadyItem, { roles, targets, knob, order }: ReadyChoice): Readonly<Record<string, unknown>> {
  const { kind, id } = item;
  switch (kind) {
    case 'motion':
      return { kind, id, ids: targets };
    case 'scene':
    case 'case':
      return { kind, id, roles, ...(knob === undefined ? {} : { knob }) };
    case 'chain':
      return { kind, effect: id as ChainEffect, order, gapMs: knob ?? GAP.start };
  }
}

export interface ReadyLine {
  from: string;
  to: string;
}

/** Why a piece cannot be used in a drawing, as far as its boxes and lines say. */
export function problemOf(item: ReadyItem, drawing: ReadyDrawing, { roles, targets, knob }: ReadyChoice): string | undefined {
  const has = drawing.pieces.length;
  const needs = item.roles.filter(({ optional }) => !optional).length;
  if (has === 0) return t.noBoxes;
  if (has < needs) return t.fewBoxes(needs, has);
  if (item.kind === 'motion') return targets.length === 0 ? t.pickPiece : undefined;
  const made = [...READY_SCENES, ...READY_CASES].find(({ id }) => id === item.id)?.build(drawing, roles, knob, texts);
  return made && isMissing(made) ? t.noLines(linesText(made.missing, drawing)) : undefined;
}

/** Connections as a person reads them. */
export function linesText(lines: readonly ReadyLine[], { pieces }: ReadyDrawing): string {
  const name = (id: string): string => pieces.find((piece) => piece.id === id)?.title ?? id;
  return lines.map(({ from, to }) => `${name(from)} → ${name(to)}`).join(', ');
}

export interface ReadyPlan {
  /** The file as if it only had this piece as its animation. */
  source?: SourceText;
  steps: readonly string[];
  /** The connections that it adds. */
  lines: readonly ReadyLine[];
  /** Why it cannot be used here. */
  problem?: string;
}

const NO_PLAN = { steps: [], lines: [] } as const;

/** The diagram on its own, still, and with its boxes where they are drawn when it gets a connection. */
function bare(doc: JsonObject, boxes: Record<string, Box>, pin: boolean): JsonObject {
  const { animate: _, ...rest } = pin && graphKind(doc) ? pinAll(doc, boxes) : doc;
  return rest;
}

const pageIn = (content: JsonObject, page: string | undefined): string | undefined => (isPagesDoc(content) ? activePage(content, page)?.id : undefined);

function diagramIn(content: JsonObject, page: string | undefined): JsonObject | undefined {
  const view = viewOf(content, page);
  return view && view.kind !== 'file' ? view.doc : undefined;
}

const edgesOf = (doc: JsonObject): ReadyLine[] => {
  const list = doc[edgeKey(doc)];
  return Array.isArray(list) ? list.flatMap((edge) => (isObject(edge) && typeof edge.from === 'string' && typeof edge.to === 'string' ? [{ from: edge.from, to: edge.to }] : [])) : [];
};

/** What a ready piece would write in the open file, without writing it. `reason`: what is said when it cannot. */
export function planOf(file: string, content: JsonObject, page: string | undefined, args: Readonly<Record<string, unknown>>, boxes: Record<string, Box>, reason?: string): ReadyPlan {
  const at = pageIn(content, page);
  const before = diagramIn(content, at);
  if (!before) return { ...NO_PLAN, problem: t.noBoxes };
  const call: CommandCall = { name: 'ready_apply', args: { ...args, mode: 'replace', connect: true }, ...(at === undefined ? {} : { page: at }) };
  const tryOn = (pin: boolean): JsonObject | undefined =>
    runCommands(editView(content, at, (doc) => bare(doc, boxes, pin)) ?? content, [call], { boxes, now: '', author: { name: '', agent: false } }).doc;
  const made = tryOn(false);
  const after = made && diagramIn(made, at);
  if (!made || !after) return { ...NO_PLAN, problem: reason ?? t.notHere };
  const lines = edgesOf(after).slice(edgesOf(before).length);
  const drawn = (lines.length > 0 && tryOn(true)) || made;
  const once = editView(drawn, at, (doc) => (isObject(doc.animate) ? { ...doc, animate: { ...doc.animate, loop: false } } : doc)) ?? drawn;
  return { source: { file: `${stripExtension(file)}.json`, text: JSON.stringify(once) }, steps: stepsOf(after).map(({ label }) => (typeof label === 'string' ? label : '')), lines };
}
