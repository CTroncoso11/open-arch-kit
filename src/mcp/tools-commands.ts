import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CanvasOp } from '../canvas-ops.js';
import { commandByName, type Command } from '../commands/index.js';
import { issuesText } from '../commands/types.js';
import { commandArgs, hasOwnPath } from './document.js';
import { attempt, ok } from './result.js';
import { ACTION_PATH } from './scene-text.js';
import { TargetShape, editMessage, editTarget, readTarget, shortEditMessage } from './target.js';

export const PageArg = z.string().optional().describe('Id de la página en un documento de páginas (default: la abierta en el panel, o la única).');

/** Commands of the shared registry that an agent with all the tools gets as named ones, in listing order. */
export const COMMAND_TOOLS: readonly string[] = [
  'add_node',
  'set_text',
  'set_fields',
  'diagram_settings',
  'lock',
  'connect',
  'move',
  'nudge',
  'resize',
  'rotate',
  'style',
  'style_rule',
  'look_apply',
  'motion_define',
  'packet_define',
  'value_define',
  'template_define',
  'transition_define',
  'effect_define',
  'package_edit',
  'table_edit',
  'chart_edit',
  'gantt_edit',
  'animation_edit',
  'scenario_edit',
  'tap_edit',
  'ready_apply',
  'dataset_edit',
  'body_edit',
  'endpoint_edit',
  'trace_edit',
  'heat_set',
  'delete',
  'order',
  'align',
  'distribute',
  'auto_arrange',
  'reparent',
  'group',
  'rename',
  'duplicate',
  'paste',
  'reverse_edge',
  'reconnect_edge',
  'edge_route',
  'relation_key',
  'part_add',
  'part_delete',
  'part_duplicate',
  'part_rename',
  'part_key',
  'start_thread',
  'reply_comment',
  'resolve_thread',
  'page_add',
  'page_rename',
  'page_move',
  'page_delete',
  'replace',
];

/** Tools that answer in one line (no line counts), like a reply in a thread. */
const SHORT_REPLY: ReadonlySet<string> = new Set(['start_thread', 'reply_comment', 'resolve_thread']);

const TargetArgs = z.looseObject({ file: TargetShape.file, path: TargetShape.path, page: PageArg });

const takesPage = (cmd: Command): boolean => cmd.scope === 'diagram' || cmd.onPage === true;

/** A field whose schema checks with code has no JSON Schema, and the whole list of tools would fail with it: it goes with its help, and the command checks the value. */
function listed(field: z.core.$ZodType): z.core.$ZodType {
  try {
    z.toJSONSchema(field, { io: 'input' });
    return field;
  } catch {
    const { description = '' } = z.globalRegistry.get(field) ?? {};
    const open = z.unknown().describe(description);
    return z.safeParse(field, undefined).success ? open.optional().describe(description) : open;
  }
}

export function toolOf(cmd: Command): { title: string; description: string; inputSchema: z.ZodRawShape } {
  const target = takesPage(cmd) ? { ...TargetShape, page: PageArg } : TargetShape;
  const own = Object.fromEntries(Object.entries(cmd.toolShape).map(([key, field]) => [key, listed(field)]));
  if (!hasOwnPath(cmd)) return { title: cmd.title, description: cmd.description, inputSchema: { ...target, ...own } };
  const shape = Object.fromEntries(Object.entries(own).map(([key, field]) => [key === 'path' ? ACTION_PATH : key, field]));
  return {
    title: cmd.title,
    description: `${cmd.description} En esta herramienta el path de una acción se llama ${ACTION_PATH}, porque path es el archivo.`,
    inputSchema: { ...target, ...shape },
  };
}

function registerCommandTool(server: McpServer, cmd: Command): void {
  server.registerTool(cmd.name, toolOf(cmd), (raw) =>
    attempt(async () => {
      const { file, path, page, ...args } = TargetArgs.parse(raw);
      const read = await readTarget({ file, path });
      const at = takesPage(cmd) ? (page ?? read.page) : undefined;
      const given = commandArgs(cmd, args);
      const wrong = hasOwnPath(cmd) ? cmd.args.safeParse(given).error : undefined;
      if (wrong) throw new Error(`${cmd.name}: ${issuesText(wrong, (field) => (field === 'path' ? ACTION_PATH : field))}`);
      const op: CanvasOp = { op: 'command', name: cmd.name, args: given, ...(at === undefined ? {} : { page: at }) };
      const message = SHORT_REPLY.has(cmd.name) ? shortEditMessage : editMessage;
      return ok(message(read.target, await editTarget(read.target, [op])));
    }),
  );
}

/** Registers the named tools generated from the command registry: the editor and the agent run the same code. */
export function registerCommandTools(server: McpServer): void {
  for (const name of COMMAND_TOOLS) {
    const cmd = commandByName(name);
    if (!cmd) throw new Error(`Comando sin registrar: ${name}`);
    registerCommandTool(server, cmd);
  }
}
