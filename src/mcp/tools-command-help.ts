import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { z } from 'zod';
import { commandGroups, commandsHelp } from '../assist/command-help.js';
import { READS } from './annotations.js';
import { attempt, ok } from './result.js';

/** The commands of the editor without a tool for each one: their list, and all the arguments of those that are needed. */
export function registerCommandHelp(server: McpServer, runners = 'canvas_edit or cloud_edit_doc'): void {
  server.registerTool(
    'command_help',
    {
      title: 'Editor commands',
      description:
        `The commands that change a diagram (add_node, connect, set_text, style, move, animation_edit, dataset_edit, page_add, start_thread…). Without names, the list in groups with what each one does. With names, what they do and all their arguments (JSON Schema): ask at once for all that you will use. A command runs as an operation of ${runners}: {op: "command", name, args, page?}.`,
      inputSchema: {
        names: z.array(z.string().min(1)).max(12).optional().describe('Commands that you will use, e.g. ["connect","style"].'),
        type: z.enum(DIAGRAM_TYPES).optional().describe('In the list, only those that work on this type of diagram.'),
      },
      annotations: READS,
    },
    ({ names, type }) => attempt(() => ok(names && names.length > 0 ? commandsHelp(names) : { groups: commandGroups(type) })),
  );
}
