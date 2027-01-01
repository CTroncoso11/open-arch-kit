import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { AgentEditResultSchema, type AgentEditResult } from '../canvas.js';
import { agentClientName } from '../agent-identity.js';
import { toJson, type CanvasOp, type JsonValue } from '../canvas-ops.js';
import type { Doc } from '../doc-text.js';
import { openText } from './all-problems.js';
import { editFile, readDoc } from './document.js';
import { panelCall, panelState } from './panel.js';
import type { Data } from './result.js';

export const TargetShape = {
  file: z.string().optional().describe('File relative to the folder of the panel (default: the one the person has open).'),
  path: z
    .string()
    .optional()
    .describe('Absolute path of a .json or .oak: works on the file directly, without a panel (file mode). When given, file is ignored.'),
};

export interface Target {
  file?: string;
  path?: string;
}

interface TargetDoc {
  /** Panel-relative file, or the absolute path in file mode. */
  name: string;
  doc: Doc;
  data: JsonValue;
  /** The page the person has open, when the panel shows this file. */
  page?: string;
  /** The same target with the panel file resolved, so a later edit hits this file even if the person switches. */
  target: Target;
}

function filePath(target: Target): string | undefined {
  if (target.path === undefined) return undefined;
  if (!isAbsolute(target.path)) throw new Error(`path must be absolute: ${target.path}`);
  return target.path;
}

/** Reads the document a tool works on: a file on disk (path) or a file of the live panel (file, default the open one). */
export async function readTarget(target: Target): Promise<TargetDoc> {
  const path = filePath(target);
  if (path) {
    const doc = await readDoc(path);
    return { name: path, doc, data: toJson(doc.data), target: { path } };
  }
  const panel = (await panelState()).panel;
  const name = target.file ?? panel?.file;
  if (!name) throw new Error('No file is open in the panel: pass file, or path for the file mode.');
  const text = await (await panelCall(`api/source?file=${encodeURIComponent(name)}`)).text();
  const doc = openText(text, name);
  const page = panel?.file === name ? (panel.page ?? undefined) : undefined;
  return { name, doc, data: toJson(doc.data), target: { file: name }, ...(page ? { page } : {}) };
}

/** Applies ops through the panel edit pipeline (presence, undo, validation) or, with path, straight to the file. */
export async function editTarget(target: Target, ops: readonly CanvasOp[], summary?: string): Promise<AgentEditResult> {
  const path = filePath(target);
  if (path) return editFile(path, ops, summary);
  const client = agentClientName();
  const res = await panelCall('api/agent/edit', { file: target.file, ops, ...(summary ? { summary } : {}), ...(client === undefined ? {} : { client }) });
  return AgentEditResultSchema.parse(await res.json());
}

/** What an edit did; `reason` says why one changed nothing. A panel of another version does not say what each command did. */
export function editData({ file, changed, done, lines, detail, summary }: AgentEditResult): Data {
  const told = detail === undefined ? {} : { detail };
  return changed ? { file, changed, ...(done === undefined ? {} : { done }), lines, ...told } : { file, changed, reason: summary, ...told };
}

/** The same without the count of lines, which says nothing of a reply in a thread. */
export function shortEditData(out: AgentEditResult): Data {
  const { lines: _lines, ...data } = editData(out);
  return data;
}
