import type { Json } from 'oak-format/engine/model/model.js';
import type { Action, MotionDefinition, MotionFrame, PacketDefinition } from 'oak-format/engine/model/scene/data.js';
import type { ActionPath } from 'oak-format/engine/model/scene/walk.js';

/* The arguments of the commands of the scenes, for who calls them. Their schemas and what they do are in motion-define.ts, packet-define.ts and animation.ts. */

/** `level`: what all the pages share, or one page. Without it, where the name already is, and the page for a new one. */
interface AtLevel {
  level?: 'file' | 'page';
}
interface Rename extends AtLevel {
  name: string;
  to: string;
}
/** Refused when something uses it, unless `force`, which takes the uses out too. */
interface Remove extends AtLevel {
  name: string;
  force?: boolean;
}

/** `null` takes a field out; the ones that are not there stay as they are. */
type Changes<T> = { [K in keyof T]?: T[K] | null };

/** `motion_define`. `set` makes the animation or changes only what it says; `frames` replaces all its points. A new one needs both. */
export type MotionDefineArgs = ({ action: 'set'; name: string; durationMs?: number; frames?: MotionFrame[] } & Changes<Pick<MotionDefinition, 'burst' | 'burstColor' | 'burstFigure' | 'ripple' | 'shine'>> & AtLevel) | ({ action: 'rename' } & Rename) | ({ action: 'remove' } & Remove);

/** `packet_define`: the packets and the own icons of the file. `svg` is the text of the file, which is kept as it is when it can be read. */
export type PacketDefineArgs =
  | ({ action: 'set_packet'; name: string; packet: Changes<PacketDefinition> } & AtLevel)
  | ({ action: 'rename_packet' } & Rename)
  | ({ action: 'remove_packet' } & Remove)
  | ({ action: 'set_icon'; name: string; svg: string } & AtLevel)
  | ({ action: 'rename_icon' } & Rename)
  | ({ action: 'remove_icon' } & Remove);

/** Whose steps an edit changes: a scenario by its id, or the only step (0) of a tap by its piece. Without them, the animation. */
interface InPlace {
  scenario?: string;
  tap?: string;
}

/**
 * What `animation_edit` gains. `step` counts from 0 and `path` is the place of an action in it (`ActionPath`).
 * - add_action: puts it in `path`, moving what is there; at the end of the step without `path`.
 * - update_action: changes only what `changes` says, and null takes an option out. Changing `do` keeps what is under it and the options that the new kind also has.
 * - move_action: takes it, with all that is under it, to the place `to`, counted after it is taken out; `toStep` is the same step when it is missing.
 * - indent_action: 1 puts it under the action above it, -1 takes it out one level.
 * - remove_action: with all that is under it, or, with `lift`, what is under it goes up one level.
 */
export type ActionEditArgs = InPlace &
  (
    | { action: 'add_action'; step: number; path?: ActionPath; do: Action }
    | { action: 'update_action'; step: number; path: ActionPath; changes: Readonly<Record<string, Json>> }
    | { action: 'move_action'; step: number; path: ActionPath; toStep?: number; to: ActionPath }
    | { action: 'indent_action'; step: number; path: ActionPath; by: 1 | -1 }
    | { action: 'remove_action'; step: number; path: ActionPath; lift?: boolean }
  );
