import type { MotionDefineArgs } from '../../../../src/commands/scene-args.ts';
import { isArrowMotion } from 'oak-format/engine/model/kinds.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { FORMAT_STYLES, type Definitions } from 'oak-format/engine/specs/look.js';
import type { HistoryMode } from '../../store/doc';
import type { Json } from 'oak-format/engine/model/model.js';
import { runUi, runUiAll, type UiRun, type UiRunOptions } from '../../commands/run';
import { freeId } from '../../spec/free-id';
import { setAtPath } from '../../store/four-commands';
import { isNameTaken, type PanelLevel } from '../styles/look';

/* What the panel of the animations reads and writes in the open file. */

const NONE: Readonly<Record<string, MotionDefinition>> = {};
const NAME_MAX = 40;

export const motionsOf = ({ place }: PanelLevel): Readonly<Record<string, MotionDefinition>> => definitionsIn(place.owner).motions ?? NONE;

/** An animation with its colours as they are drawn, without the names that do not exist. */
export const finalMotion = (motion: MotionDefinition, colors: Definitions['colors']): MotionDefinition =>
  definitionsIn(resolveLook({ format: FORMAT_STYLES, colors, motions: { it: motion } })).motions?.it ?? motion;

/** Whether a name cannot be given to a new animation: something of the page has it, or Oak itself. */
export const isMotionTaken = (levels: readonly PanelLevel[], name: string): boolean => isArrowMotion(name) || isNameTaken(levels, 'motions', name);

/** The name, or with a number after it when it is taken. */
export function freeName(levels: readonly PanelLevel[], name: string): string {
  const isTaken = (id: string): boolean => isMotionTaken(levels, id);
  const base = name.replace(/-\d+$/, '');
  return isTaken(name) ? freeId(base, (id) => id === base || isTaken(id), { max: NAME_MAX }) : name;
}

export const defineMotion = (args: MotionDefineArgs, options: UiRunOptions = {}): UiRun => runUi('motion_define', args, { keepSelection: true, ...options });

const pathOf = ({ place }: PanelLevel, name: string): string => [place.at, 'motions', name].filter(Boolean).join('.');

/** Writes what comes out of the piece of an animation, which `motion_define` does not take whole: sparks, rings and shine. */
export const setMotionFields = (level: PanelLevel, name: string, fields: Readonly<Record<string, Json>>, mode?: HistoryMode): boolean => setAtPath(pathOf(level, name), fields, mode).changed;

/** Makes an animation as another one, with all that it has, as one undo step. */
export function copyMotion(level: PanelLevel, paged: boolean, name: string, { durationMs, frames, ...sparks }: MotionDefinition): boolean {
  const made = { name: 'motion_define', args: { action: 'set', name, durationMs, frames, ...(paged ? { level: level.level } : {}) } };
  const more = Object.keys(sparks).length === 0 ? [] : [{ name: 'raw_set', args: { id: pathOf(level, name), fields: sparks } }];
  return runUiAll([made, ...more], { keepSelection: true }).changed;
}
