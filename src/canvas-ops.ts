import { z } from 'zod';
import {
  RawOpSchema,
  atPath,
  findElement,
  joinSummaries,
  summarizeRawOps,
  POSITIONED_TYPES,
  type DataOp as RawDataOp,
} from './commands/raw.js';
import type { JsonObject as ModelObject } from './model/index.js';
import { isJsonObject, toJson, type JsonValue } from './json-value.js';

export { isJsonObject, toJson, type JsonValue };
export type JsonObject = ModelObject;
export { atPath, findElement, POSITIONED_TYPES };

const CommandOpSchema = z.object({
  op: z.literal('command'),
  name: z.string().min(1).describe('Nombre del comando del editor (align, distribute, auto_arrange, rename, duplicate, reverse_edge, page_add, style_rule, motion_define, packet_define, animation_edit...).'),
  args: z.record(z.string(), z.unknown()).optional().describe('Argumentos del comando.'),
  page: z.string().min(1).optional().describe('Página del documento de páginas sobre la que corre (default: la primera).'),
});

/** The raw JSON ops (set, add, delete, move, replace) plus `command`: any command of the shared registry. */
export const CanvasOpSchema = z.discriminatedUnion('op', [...RawOpSchema.options, CommandOpSchema]);
export type CanvasOp = z.infer<typeof CanvasOpSchema>;
export type DataOp = RawDataOp;

const describeOp = (op: CanvasOp): string => (op.op === 'command' ? `${op.name}${op.page ? ` (${op.page})` : ''}` : summarizeRawOps([op]));

export const summarize = (ops: readonly CanvasOp[]): string => joinSummaries(ops.map(describeOp));
