import { z } from 'zod';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { commandByName, type Command } from '../commands/index.js';
import { hiddenCommand, offeredCommands } from './command-help.js';

export const CommandCallSchema = z.object({
  name: z.string().min(1),
  args: z.looseObject({}).default({}),
  page: z.string().min(1).optional(),
});
export type AssistCommandCall = z.infer<typeof CommandCallSchema>;

export const AssistCommandsSchema = z.array(CommandCallSchema).min(1);

const UNDO_NOTE = / Un solo paso deshacible\./;

interface Prop {
  type?: string | string[];
  enum?: readonly unknown[];
  items?: Prop;
  anyOf?: readonly Prop[];
}

function typeText(prop: Prop): string {
  if (prop.enum) return prop.enum.map(String).join('|');
  if (prop.anyOf) return [...new Set(prop.anyOf.map(typeText))].join('|');
  if (prop.type === 'array') return `${prop.items ? typeText(prop.items) : 'valor'}[]`;
  if (prop.type === 'object' || prop.type === undefined) return 'objeto';
  return Array.isArray(prop.type) ? prop.type.join('|') : prop.type;
}

/** The flat shape, because a command whose arguments depend on `action` has no list of them in its own schema. */
function argsText(cmd: Command): string {
  const json = z.toJSONSchema(z.object(cmd.toolShape), { unrepresentable: 'any', io: 'input' });
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties ?? {})
    .map(([key, prop]) => `${key}${required.has(key) ? '' : '?'}: ${typeText(prop as Prop)}`)
    .join(', ');
}

/** The commands with their arguments, one line each, for a model that cannot ask for them; only those of one type of diagram when it is given. */
export function commandCatalogue(type?: string): string {
  return offeredCommands()
    .filter(({ types }) => type === undefined || types === undefined || types.some((known) => known === type))
    .map((c) => `- ${c.name}(${argsText(c)})${c.scope === 'file' ? ' [archivo]' : ''}: ${c.description.replace(UNDO_NOTE, '')}`)
    .join('\n');
}

export type CommandsCheck = { calls: AssistCommandCall[] } | { problems: string[] };

const issueText = (path: readonly PropertyKey[], message: string): string => (path.length > 0 ? `${path.map(String).join('.')}: ${message}` : message);

/** Validates the model's `commands` block with the registry's own schemas: known names and well-formed arguments. */
export function checkCommands(raw: unknown): CommandsCheck {
  const list = AssistCommandsSchema.safeParse(raw);
  if (!list.success) return { problems: list.error.issues.map((i) => issueText(i.path, i.message)) };
  const problems = list.data.flatMap((call, i) => {
    const cmd = hiddenCommand(call.name) ? undefined : commandByName(call.name);
    if (!cmd) return [serverTexts().assist.unknownCommand(i + 1, call.name, offeredCommands().map((c) => c.name).join(', '))];
    const parsed = cmd.args.safeParse(call.args);
    return parsed.success ? [] : parsed.error.issues.map((issue) => `#${i + 1} ${call.name}: ${issueText(issue.path, issue.message)}`);
  });
  return problems.length > 0 ? { problems } : { calls: list.data };
}

/** Parses the body of a `commands` block (a JSON array of calls) and validates it. */
export function parseCommandsBlock(body: string): CommandsCheck {
  try {
    return checkCommands(JSON.parse(body));
  } catch (err) {
    return { problems: [serverTexts().assist.invalidJson(err instanceof Error ? err.message : String(err))] };
  }
}
