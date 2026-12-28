import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { z } from 'zod';
import { commandHelp, commandIndex } from '../assist/command-help.js';
import { READS } from './annotations.js';
import { attempt, ok } from './result.js';

/** The commands of the editor without a tool for each one: their list, and all the arguments of those that are needed. */
export function registerCommandHelp(server: McpServer, runners = 'canvas_edit o de cloud_edit_doc'): void {
  server.registerTool(
    'command_help',
    {
      title: 'Comandos del editor',
      description:
        `Los comandos que cambian un diagrama (add_node, connect, set_text, style, move, animation_edit, dataset_edit, page_add, start_thread…). Sin names, la lista con una línea de cada uno. Con names, qué hacen y todos sus argumentos: pide de una vez los que vas a usar. Un comando corre como operación de ${runners}: {op: "command", name, args, page?}.`,
      inputSchema: {
        names: z.array(z.string().min(1)).max(12).optional().describe('Comandos que vas a usar, ej. ["connect","style"].'),
        type: z.enum(DIAGRAM_TYPES).optional().describe('En la lista, solo los que sirven en este tipo de diagrama.'),
      },
      annotations: READS,
    },
    ({ names, type }) => attempt(() => ok(names && names.length > 0 ? commandHelp(names) : commandIndex(type))),
  );
}
