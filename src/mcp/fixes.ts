import { ZodError } from 'zod';
import { PALETTE } from 'oak-format/engine/specs/color.js';
import { setKeys } from 'oak-format/engine/model/look/animated.js';
import { PAINT_KEYS } from 'oak-format/engine/model/look/resolve.js';
import { commandByName } from '../commands/index.js';
import { SourceError } from '../source.js';
import { PanelRefusal } from './panel-refusal.js';
import { Refused } from './refused.js';

/* The message of a mistake says what is wrong; this says which command, tool or line of the text solves it. It goes by the field, not by the message. */

type Keys = readonly string[];

interface Fix {
  fits: (keys: Keys) => boolean;
  text: () => string;
}

const last = (keys: Keys): string => keys.filter((key) => !/^\d+$/.test(key)).at(-1) ?? '';
const inAction = (keys: Keys): boolean => keys.includes('actions');
const endsIn =
  (...names: string[]) =>
  (keys: Keys): boolean =>
    names.includes(last(keys));

const FIXES: readonly Fix[] = [
  { fits: endsIn('packet', 'carry'), text: () => 'Packet: create it with packet_define {action: "set_packet", name, packet: {label?, color?, …}}, or with the line `packet <name>` in the .oak.' },
  { fits: (keys) => /(^|\.)(table|heat\.data|data\.from)$/.test(keys.join('.')) || (inAction(keys) && endsIn('data')(keys)), text: () => 'Dataset: create it with dataset_edit {action: "create", name, columns, rows} or {name, text}. In the action value, data is a value of the scenario: add it with scenario_edit {action: "set", id, data}.' },
  { fits: (keys) => keys.includes('seen'), text: () => 'Value of a scenario: each name in seen must be in data, and on is the id of a box (scenario_edit {action: "set", id, data, seen}).' },
  { fits: endsIn('body'), text: () => 'Body: create it with body_edit {action: "create", name, text, format?}.' },
  { fits: endsIn('endpoints'), text: () => 'Endpoint: create it with endpoint_edit {action: "add", box, id, method, url}; its name is box.id.' },
  { fits: endsIn('metrics'), text: () => 'Measure: the name is the meter of the box (set_fields {meter, value, max, unit}).' },
  { fits: endsIn('motion'), text: () => 'Own animation: create it with motion_define {action: "set", name, durationMs, frames}, or with the line `motion <name> 600ms` and its `at` lines in the .oak.' },
  { fits: (keys) => inAction(keys) && endsIn('on', 'path', 'from', 'to')(keys), text: () => 'Pieces of an action: use ids of the diagram. A connection must exist between the two pieces (in either direction): create it with connect.' },
  {
    fits: (keys) => inAction(keys) && keys.includes('look'),
    text: () => `What set changes · box: ${setKeys('node').join(', ')} · shape: ${setKeys('shape').join(', ')} · connection: ${setKeys('edge').join(', ')} · group: ${setKeys('zone').join(', ')}.`,
  },
  { fits: endsIn('class'), text: () => 'Style: create it with style_rule {action: "set_style", name: ".name", look}, or with the line `style .name [ … ]` in the .oak.' },
  { fits: endsIn(...PAINT_KEYS), text: () => `Color: use #rrggbb, #rrggbbaa for one with transparency (only in fills and borders), the palette (${Object.keys(PALETTE).join(', ')}) or a color of the file, which style_rule {action: "set_color", name, value} creates.` },
  { fits: endsIn('icon'), text: () => 'Icon: search it with find_icons_for. Add one of your own with packet_define {action: "set_icon", name, svg} and use it as own:<name>.' },
  { fits: endsIn('tech'), text: () => 'Technology: search its key with list_tech or find_icons_for.' },
];

function pathsOf(err: unknown): Keys[] {
  if (err instanceof ZodError) return err.issues.map(({ path }) => path.map(String));
  return err instanceof SourceError || err instanceof PanelRefusal ? err.diagnostics.map(({ path }) => path.split('.')) : [];
}

/** An agent looks for a tool with the name it reads, and most commands are not one. */
const RUN_COMMAND = 'Commands run in canvas_edit or cloud_edit_doc: {op: "command", name, args, page?}. command_help {names} gives their arguments.';
const namesCommand = (text: string): boolean => (text.match(/\w+/g) ?? []).some((word) => commandByName(word) !== undefined);

/** How to put right what was refused, one line for each kind of mistake; empty when its messages already say all. */
export function fixesFor(err: unknown): string[] {
  const own = err instanceof Refused || (err instanceof PanelRefusal && err.instead.length > 0) ? err.instead.map((tool) => `Use ${tool}.`) : pathsOf(err).flatMap((keys) => FIXES.filter(({ fits }) => fits(keys)).map(({ text }) => text()));
  const fixes = [...new Set(own)];
  return fixes.some(namesCommand) ? [...fixes, RUN_COMMAND] : fixes;
}
