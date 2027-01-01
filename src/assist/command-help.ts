import { z } from 'zod';
import { suggest } from 'oak-format/engine/suggest.js';
import { COMMANDS, commandByName, type Command, type DiagramType } from '../commands/index.js';

/** Commands a model must not call: `replace` is the full-file answer, `paste` needs the editor clipboard and `raw_*` edit by JSON path. */
export const hiddenCommand = (name: string): boolean => name === 'replace' || name === 'paste' || name.startsWith('raw_');

export const offeredCommands = (): readonly Command[] => COMMANDS.filter(({ name }) => !hiddenCommand(name));

const GROUPS: readonly (readonly [title: string, names: readonly string[]])[] = [
  ['Elements', ['add_node', 'set_text', 'set_fields', 'delete', 'duplicate', 'rename', 'reparent', 'group', 'table_edit']],
  ['Connections', ['connect', 'reverse_edge', 'reconnect_edge', 'edge_route', 'relation_key']],
  ['Layout', ['move', 'nudge', 'resize', 'rotate', 'align', 'distribute', 'auto_arrange', 'lock', 'order']],
  ['Look and settings', ['style', 'style_rule', 'look_apply', 'diagram_settings']],
  ['Parts and charts', ['part_add', 'part_delete', 'part_duplicate', 'part_rename', 'part_key', 'chart_edit', 'chart_shape', 'sankey_edit', 'topic_edit', 'gantt_edit']],
  ['Movement', ['animation_edit', 'motion_define', 'packet_define', 'scenario_edit', 'tap_edit', 'ready_apply']],
  ['Constants, templates, effects and packages', ['value_define', 'template_define', 'transition_define', 'effect_define', 'package_edit']],
  ['Data', ['dataset_edit', 'body_edit', 'endpoint_edit', 'trace_edit', 'heat_set']],
  ['Comments and pages', ['start_thread', 'reply_comment', 'resolve_thread', 'page_add', 'page_rename', 'page_move', 'page_delete']],
];
const OTHERS = 'Others';
const LINE_MAX = 105;

/** A full stop or a colon outside brackets ends what a command is, and the details follow. */
function firstSentence(text: string): string {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '(' || char === '[' || char === '{') depth++;
    else if (char === ')' || char === ']' || char === '}') depth--;
    else if (depth === 0 && (char === '.' || char === ':') && /^($|\s+\p{Lu}|\s)/u.test(text.slice(i + 1))) return text.slice(0, i);
  }
  return text;
}

/** Cuts at a comma, a bracket or a word, so that what is left still reads. */
function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max);
  const clause = Math.max(room.lastIndexOf(', '), room.lastIndexOf(' ('), room.lastIndexOf('; '));
  return `${room.slice(0, clause > max / 2 ? clause : room.lastIndexOf(' '))}…`;
}

const indexLine = ({ name, description }: Command, max: number): string => {
  const head = `- ${name}: `;
  return head + shortened(firstSentence(description), max - head.length);
};

const worksOn = (type: DiagramType | undefined) => (command: Command): boolean => type === undefined || command.types === undefined || command.types.includes(type);

/** The commands that an agent can run, for one type of diagram when it is given. */
function groupsFor(type?: DiagramType): { title: string; commands: Command[] }[] {
  const commands = offeredCommands().filter(worksOn(type));
  const grouped = new Set(GROUPS.flatMap(([, names]) => names));
  const groups = [...GROUPS, [OTHERS, commands.map(({ name }) => name).filter((name) => !grouped.has(name))] as const];
  return groups.flatMap(([title, names]) => {
    const found = names.flatMap((name) => commands.filter((command) => command.name === name));
    return found.length > 0 ? [{ title, commands: found }] : [];
  });
}

/** One short line for each command that an agent can run, for one type of diagram when it is given. */
export const commandIndex = (type?: DiagramType, lineMax = LINE_MAX): string =>
  groupsFor(type)
    .map(({ title, commands }) => `## ${title}\n${commands.map((command) => indexLine(command, lineMax)).join('\n')}`)
    .join('\n');

interface CommandGroup {
  title: string;
  commands: { name: string; does: string }[];
}

/** The same list as data. */
export const commandGroups = (type?: DiagramType): CommandGroup[] =>
  groupsFor(type).map(({ title, commands }) => ({ title, commands: commands.map(({ name, description }) => ({ name, does: shortened(firstSentence(description), LINE_MAX) })) }));

type JsonSchema = z.core.JSONSchema.BaseSchema;

/** A field that checks with code has no JSON Schema of its own: it goes as any value, with its help. */
const jsonSchema = (schema: z.core.$ZodType): JsonSchema => z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' });

const compact = (schema: JsonSchema): string => JSON.stringify(schema, (key, value: unknown) => (key === '$schema' || (key === 'additionalProperties' && value === false) ? undefined : value));

/** The arguments of each action of a union; one that may be missing ends in `?`. */
function actionsOf(args: z.ZodDiscriminatedUnion): [name: string, keys: string[]][] {
  return args.options.flatMap((option) => {
    const { properties = {}, required = [] } = jsonSchema(option);
    const { action, ...rest } = properties;
    const names = typeof action === 'object' ? (action.enum ?? [action.const]) : [];
    const keys = Object.keys(rest).map((key) => (required.includes(key) ? key : `${key}?`));
    return names.map((name): [string, string[]] => [String(name), keys]);
  });
}

/** `name {a, b?}` for each action of a union. */
const actionsText = (args: z.ZodDiscriminatedUnion): string =>
  actionsOf(args)
    .map(([name, keys]) => `- ${name} {${keys.join(', ')}}`)
    .join('\n');

function helpOf(command: Command): string {
  const head = `### ${command.name}${command.scope === 'file' ? ' [file]' : ''}\n${command.description}`;
  if (command.args instanceof z.ZodObject) return `${head}\nArguments (JSON Schema): ${compact(jsonSchema(command.args))}`;
  return `${head}\nArguments (JSON Schema): ${compact(jsonSchema(z.object(command.toolShape)))}\nArguments that each action takes:\n${actionsText(command.args)}`;
}

function alikeTo(name: string): string[] {
  const names = offeredCommands().map((command) => command.name);
  const words = name.split('_').filter((word) => word.length > 2);
  return names.filter((known) => suggest(name, [known]) !== '' || words.some((word) => known.split('_').includes(word)));
}

function unknownHelp(name: string): string {
  const alike = alikeTo(name);
  return `There is no command "${name}".${alike.length > 0 ? ` Alike: ${alike.join(', ')}.` : ''}`;
}

const offered = (name: string): Command | undefined => (hiddenCommand(name) ? undefined : commandByName(name));

function helpFor(name: string): string {
  const command = offered(name);
  return command ? helpOf(command) : unknownHelp(name);
}

interface CommandHelp {
  name: string;
  /** It works on the whole file and not on one diagram. */
  wholeFile?: true;
  description: string;
  /** JSON Schema. */
  arguments: unknown;
  /** Which of the arguments each action takes; `?` marks one that may be missing. */
  actions?: Record<string, string[]>;
}

const helpDataOf = ({ name, scope, description, args, toolShape }: Command): CommandHelp => ({
  name,
  ...(scope === 'file' ? { wholeFile: true } : {}),
  description,
  arguments: JSON.parse(compact(jsonSchema(args instanceof z.ZodObject ? args : z.object(toolShape)))),
  ...(args instanceof z.ZodObject ? {} : { actions: Object.fromEntries(actionsOf(args)) }),
});

/** What some commands do and all their arguments, as data; a name that is not one comes with the ones alike. */
export function commandsHelp(names: readonly string[]): { commands: CommandHelp[]; unknown?: { name: string; alike: string[] }[] } {
  const asked = [...new Set(names)];
  const unknown = asked.filter((name) => !offered(name)).map((name) => ({ name, alike: alikeTo(name) }));
  return { commands: asked.flatMap((name) => offered(name) ?? []).map(helpDataOf), ...(unknown.length > 0 ? { unknown } : {}) };
}

/** What some commands do and all their arguments, as JSON Schema with its help. An unknown name says which ones are alike. */
export const commandHelp = (names: readonly string[]): string => [...new Set(names)].map(helpFor).join('\n\n');

/** The help of the first commands that fit in `room` letters, at least one, and the names of those that did not. */
export function commandHelpWithin(names: readonly string[], room: number): string {
  const told: string[] = [];
  const left: string[] = [];
  let letters = 0;
  for (const name of new Set(names)) {
    const help = helpFor(name);
    if (left.length > 0 || (told.length > 0 && letters + help.length > room)) left.push(name);
    else {
      told.push(help);
      letters += help.length;
    }
  }
  return [...told, ...(left.length > 0 ? [`(There was no room for: ${left.join(', ')}. Ask for them in another call if you use them.)`] : [])].join('\n\n');
}
