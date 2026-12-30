import { z } from 'zod';
import { suggest } from 'oak-format/engine/suggest.js';
import { COMMANDS, commandByName, type Command, type DiagramType } from '../commands/index.js';

/** Commands a model must not call: `replace` is the full-file answer, `paste` needs the editor clipboard and `raw_*` edit by JSON path. */
export const hiddenCommand = (name: string): boolean => name === 'replace' || name === 'paste' || name.startsWith('raw_');

export const offeredCommands = (): readonly Command[] => COMMANDS.filter(({ name }) => !hiddenCommand(name));

const GROUPS: readonly (readonly [title: string, names: readonly string[]])[] = [
  ['Elementos', ['add_node', 'set_text', 'set_fields', 'delete', 'duplicate', 'rename', 'reparent', 'group', 'table_edit']],
  ['Conexiones', ['connect', 'reverse_edge', 'reconnect_edge', 'edge_route', 'relation_key']],
  ['Disposición', ['move', 'nudge', 'resize', 'rotate', 'align', 'distribute', 'auto_arrange', 'lock', 'order']],
  ['Aspecto y ajustes', ['style', 'style_rule', 'look_apply', 'diagram_settings']],
  ['Partes y gráficos', ['part_add', 'part_delete', 'part_duplicate', 'part_rename', 'part_key', 'chart_edit', 'chart_shape', 'sankey_edit', 'topic_edit', 'gantt_edit']],
  ['Movimiento', ['animation_edit', 'motion_define', 'packet_define', 'scenario_edit', 'tap_edit', 'ready_apply']],
  ['Constantes, plantillas, efectos y paquetes', ['value_define', 'template_define', 'transition_define', 'effect_define', 'package_edit']],
  ['Datos', ['dataset_edit', 'body_edit', 'endpoint_edit', 'trace_edit', 'heat_set']],
  ['Comentarios y páginas', ['start_thread', 'reply_comment', 'resolve_thread', 'page_add', 'page_rename', 'page_move', 'page_delete']],
];
const OTHERS = 'Otros';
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

/** One short line for each command that an agent can run, for one type of diagram when it is given. */
export function commandIndex(type?: DiagramType, lineMax = LINE_MAX): string {
  const commands = offeredCommands().filter(worksOn(type));
  const grouped = new Set(GROUPS.flatMap(([, names]) => names));
  const groups = [...GROUPS, [OTHERS, commands.map(({ name }) => name).filter((name) => !grouped.has(name))] as const];
  return groups
    .flatMap(([title, names]) => {
      const lines = names.flatMap((name) => commands.filter((command) => command.name === name).map((command) => indexLine(command, lineMax)));
      return lines.length > 0 ? [`## ${title}\n${lines.join('\n')}`] : [];
    })
    .join('\n');
}

type JsonSchema = z.core.JSONSchema.BaseSchema;

/** A field that checks with code has no JSON Schema of its own: it goes as any value, with its help. */
const jsonSchema = (schema: z.core.$ZodType): JsonSchema => z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' });

const compact = (schema: JsonSchema): string => JSON.stringify(schema, (key, value: unknown) => (key === '$schema' || (key === 'additionalProperties' && value === false) ? undefined : value));

/** `name {a, b?}` for each action of a union. */
function actionsText(args: z.ZodDiscriminatedUnion): string {
  return args.options
    .flatMap((option) => {
      const { properties = {}, required = [] } = jsonSchema(option);
      const { action, ...rest } = properties;
      const names = typeof action === 'object' ? (action.enum ?? [action.const]) : [];
      const keys = Object.keys(rest).map((key) => (required.includes(key) ? key : `${key}?`));
      return names.map((name) => `- ${String(name)} {${keys.join(', ')}}`);
    })
    .join('\n');
}

function helpOf(command: Command): string {
  const head = `### ${command.name}${command.scope === 'file' ? ' [archivo]' : ''}\n${command.description}`;
  if (command.args instanceof z.ZodObject) return `${head}\nArgumentos (JSON Schema): ${compact(jsonSchema(command.args))}`;
  return `${head}\nArgumentos (JSON Schema): ${compact(jsonSchema(z.object(command.toolShape)))}\nQué argumentos toma cada action:\n${actionsText(command.args)}`;
}

function unknownHelp(name: string): string {
  const names = offeredCommands().map((command) => command.name);
  const words = name.split('_').filter((word) => word.length > 2);
  const alike = names.filter((known) => words.some((word) => known.split('_').includes(word)));
  return `No hay un comando «${name}». ${suggest(name, names)}${alike.length > 0 ? ` Parecidos: ${alike.join(', ')}.` : ''}`.trimEnd();
}

function helpFor(name: string): string {
  const command = hiddenCommand(name) ? undefined : commandByName(name);
  return command ? helpOf(command) : unknownHelp(name);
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
