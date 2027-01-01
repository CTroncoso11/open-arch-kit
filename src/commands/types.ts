import { z } from 'zod';
import type { readPack, withPackage } from 'oak-format/engine/model/four/pack.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { Box, DIAGRAM_TYPES, IconCatalog, JsonObject, Selection } from '../model/index.js';
import { commandsTexts } from '../i18n/commands.js';

export type DiagramType = (typeof DIAGRAM_TYPES)[number];

/** Diagram types whose nodes, state notes and zones have positions. */
export const POSITIONED: readonly DiagramType[] = ['flow', 'architecture', 'er', 'class', 'state'];

/** `diagram` runs on the active page view; `file` runs on the whole file (pages ops, replace, raw ops). */
type CommandScope = 'diagram' | 'file';

export interface CommandAuthor {
  name: string;
  agent: boolean;
}

export interface PackTools {
  readPack: typeof readPack;
  withPackage: typeof withPackage;
}

export interface CommandCtx {
  /** Canvas boxes of the view (web: DOM; agent: server render). Empty when unknown. */
  boxes: Record<string, Box>;
  /** ISO time written on comments and replies. */
  now: string;
  author: CommandAuthor;
  /** Library icon catalog (Node files or web lazy store); undefined answer by icon syntax only. */
  icons?: IconCatalog;
  /** What the .oak reader says against a document, for the commands that write any field. The panel has no such command and leaves the reader out of its first load. */
  unreadable?: (doc: JsonObject) => string | undefined;
  /** How a package goes into a file, for the command that takes one. It brings the .oak reader with it, so the panel gives it when that is loaded. */
  packs?: PackTools;
  /** What the strict check says first against a whole file, for the commands that take a diagram from outside. The panel only gives them its own templates. */
  refusal?: (file: JsonObject) => string | undefined;
  /** Page of a pages file the command works on (default: the first one). `runCommand` fills it from the call. */
  page?: string;
  /** The colours and styles that the page sees, its own and those of its file. `runCommand` fills it for a pages file. */
  shared?: Definitions;
}

export interface CommandResult {
  /** Undefined when nothing changed. */
  doc?: JsonObject;
  selection?: Selection;
  /** Ids (or JSON paths) of the elements the command changed or made. */
  touched: string[];
  summary: string;
  /** Extra lines after the summary (e.g. the resulting paint order). */
  detail?: string;
  /** Reason, in the reader's language, when the command was refused; `doc` is then undefined. */
  refused?: string;
  /** With `refused`, for an agent: the commands or tools that do what was asked. The reason is also read by people, who do not have them. */
  instead?: readonly string[];
}

type ArgsSchema = z.ZodObject | z.ZodDiscriminatedUnion;

interface CommandDef<T> {
  /** Arguments that an agent writes by habit, and what it takes instead. */
  instead?: Readonly<Record<string, string>>;
  name: string;
  title: string;
  description: string;
  args: z.ZodType<T> & ArgsSchema;
  /** Flat input shape for tool adapters (MCP); required when `args` is a union, which has no shape of its own. */
  toolShape?: z.ZodRawShape;
  scope: CommandScope;
  /** Diagram types the command works on; undefined = any. */
  types?: readonly DiagramType[];
  needs?: { boxes?: true };
  /** The result is another document and not an edit of the one it gets: its animation steps are left as they come. */
  replaces?: true;
  /** A `file` command that also needs to know the page (`ctx.page`). */
  onPage?: true;
  run(doc: JsonObject, args: T, ctx: CommandCtx): CommandResult;
}

/** A registered command with its argument type erased: `execute` validates the raw args with `args` and runs. */
export interface Command {
  name: string;
  title: string;
  description: string;
  args: ArgsSchema;
  /** Flat input shape for tool adapters; `args` still validates every call. */
  toolShape: z.ZodRawShape;
  scope: CommandScope;
  types?: readonly DiagramType[];
  needs?: { boxes?: true };
  replaces?: true;
  onPage?: true;
  execute(doc: JsonObject, args: unknown, ctx: CommandCtx): CommandResult;
}

export const noChange = (): string => commandsTexts().common.noChange;

export function refuse(reason: string, instead?: readonly string[]): CommandResult {
  return { touched: [], summary: reason, refused: reason, ...(instead ? { instead } : {}) };
}

/** Result of a pure edit: `doc` only when `next` differs from `before` (model patches always copy, so compare the content). */
export function edited(before: JsonObject, next: JsonObject, touched: string[], summary: string, selection?: Selection): CommandResult {
  if (next === before || JSON.stringify(next) === JSON.stringify(before)) return { touched: [], summary: `${noChange()}${summary}` };
  return selection ? { doc: next, touched, summary, selection } : { doc: next, touched, summary };
}

/** What is wrong with some arguments; `named` gives a field the name that the caller knows. */
export const issuesText = (error: z.ZodError, named: (field: string) => string = (field) => field): string =>
  error.issues.map(({ path: [field, ...rest], message }) => (field === undefined ? message : `${[named(String(field)), ...rest.map(String)].join('.')}: ${message}`)).join('; ');

/** An argument that the command does not have: left out in silence, the agent would believe that it was done. */
const unknownArgs = (raw: unknown, shape: z.ZodRawShape): string[] =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? Object.entries(raw).flatMap(([key, value]) => (value === undefined || Object.hasOwn(shape, key) ? [] : [key])) : [];

function unknownText(unknown: readonly string[], instead: Readonly<Record<string, string>>, takes: readonly string[]): string {
  const { unknownArg, takesArgs } = commandsTexts().run;
  const other = (key: string): string | undefined => (Object.hasOwn(instead, key) ? instead[key] : undefined);
  const told = unknown.map((key) => unknownArg(key, other(key))).join(' ');
  return unknown.every((key) => other(key) !== undefined) ? told : `${told} ${takesArgs(takes.join(', '))}`;
}

export function defineCommand<T>(def: CommandDef<T>): Command {
  const { run, toolShape, instead = {}, ...meta } = def;
  const shape = toolShape ?? (def.args instanceof z.ZodObject ? def.args.shape : undefined);
  if (!shape) throw new Error(`${def.name}: a command with union args needs toolShape.`);
  const isOpen = def.args instanceof z.ZodObject && def.args.def.catchall !== undefined;
  return {
    ...meta,
    toolShape: shape,
    execute(doc, raw, ctx) {
      const unknown = isOpen ? [] : unknownArgs(raw, shape);
      if (unknown.length > 0) return refuse(`${def.name}: ${unknownText(unknown, instead, Object.keys(shape))}`);
      const parsed = def.args.safeParse(raw ?? {});
      if (!parsed.success) return refuse(`${def.name}: ${issuesText(parsed.error)}`);
      return run(doc, parsed.data, ctx);
    },
  };
}
