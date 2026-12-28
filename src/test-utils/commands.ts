import { expect } from 'vitest';
import { runCommand } from '../commands/run.js';
import type { CommandCtx, CommandResult } from '../commands/types.js';
import type { JsonObject } from '../model/index.js';
import * as packs from 'oak-format/engine/model/four/pack.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';

/* How the tests of the commands run one and read what it leaves. */

export const CTX: CommandCtx = { boxes: {}, now: '2026-12-24T10:00:00.000Z', author: { name: 'Agente', agent: true }, packs };

export const runOn = (doc: JsonObject, name: string, args: unknown, page?: string): CommandResult => runCommand(doc, { name, args, ...(page === undefined ? {} : { page }) }, CTX);

export function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

/** The file after the command, which a strict reading must accept. */
export function sound(r: CommandResult): JsonObject {
  const doc = changed(r);
  expect(() => checkDiagram(doc)).not.toThrow();
  return doc;
}
