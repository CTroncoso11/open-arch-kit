import type { Json } from 'oak-format/engine/model/model.js';
import type { Template, TransitionDefinition } from 'oak-format/engine/model/four/types.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { runUi, type UiRun } from '../commands/run';
import type { HistoryMode } from './doc';

/* The edits of the panels of format 4: everything goes through the shared commands. */

type AtLevel = { level?: 'file' | 'page' };
type Rename = { action: 'rename'; name: string; to: string } & AtLevel;

type ValueArgs = Rename | ({ action: 'set'; name: string; value: string } & AtLevel);
type TemplateArgs = Rename | ({ action: 'set'; name: string; template: Template } & AtLevel);
type TransitionArgs = Rename | ({ action: 'set'; name: string; durationMs?: number; frames?: TransitionDefinition['frames'] } & AtLevel);
type EffectArgs = Rename | ({ action: 'set'; name: string; actions: readonly Action[] } & AtLevel);
type PackageArgs = { action: 'add' | 'update'; pack: string } | { action: 'remove'; name: string; force?: boolean };

const run = (command: string, args: object, mode: HistoryMode = 'push'): UiRun => runUi(command, args, { keepSelection: true, mode });

export const defineValue = (args: ValueArgs, mode?: HistoryMode): UiRun => run('value_define', args, mode);
export const defineTemplate = (args: TemplateArgs, mode?: HistoryMode): UiRun => run('template_define', args, mode);
export const defineTransition = (args: TransitionArgs, mode?: HistoryMode): UiRun => run('transition_define', args, mode);
export const defineEffect = (args: EffectArgs, mode?: HistoryMode): UiRun => run('effect_define', args, mode);
export const editPackage = (args: PackageArgs): UiRun => run('package_edit', args);

/** Writes fields of the object at a path of the file; null takes one out. */
export const setAtPath = (path: string, fields: Readonly<Record<string, Json>>, mode?: HistoryMode): UiRun => run('raw_set', { id: path, fields }, mode);

