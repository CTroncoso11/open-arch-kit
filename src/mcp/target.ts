import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { AgentEditResultSchema, type AgentEditResult } from '../canvas.js';
import { agentClientName } from '../agent-identity.js';
import { toJson, type CanvasOp, type JsonValue } from '../canvas-ops.js';
import { noChange, saysNoChange } from '../commands/index.js';
import type { Doc } from '../doc-text.js';
import { openText } from './all-problems.js';
import { editFile, readDoc } from './document.js';
import { panelCall, panelState } from './panel.js';

export const TargetShape = {
  file: z.string().optional().describe('Archivo relativo a la carpeta del panel (default: el que la persona tiene abierto).'),
  path: z
    .string()
    .optional()
    .describe('Ruta absoluta de un .json o .oak: trabaja sobre el archivo directo, sin panel (modo archivo). Si va, file se ignora.'),
};

export interface Target {
  file?: string;
  path?: string;
}

export interface TargetDoc {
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
  if (!isAbsolute(target.path)) throw new Error(`path debe ser absoluta: ${target.path}`);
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
  if (!name) throw new Error('No hay ningún archivo abierto en el panel: pasa file, o path para el modo archivo.');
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

const savedNote = (target: Target): string => (target.path ? 'Archivo validado y escrito.' : 'El panel ya lo muestra y la persona puede deshacerlo.');

const withDetail = (text: string, detail: string | undefined): string => (detail === undefined ? text : `${text}\n${detail}`);

const unchanged = (out: AgentEditResult): string =>
  saysNoChange(out.summary) ? withDetail(out.summary, out.detail) : `${noChange()}${out.file} ya tenía ese contenido.`;

export function editMessage(target: Target, out: AgentEditResult): string {
  if (!out.changed) return unchanged(out);
  return withDetail(`Guardado ${out.file}: ${out.summary}\n${out.lines.before} → ${out.lines.after} líneas. ${savedNote(target)}`, out.detail);
}

export const shortEditMessage = (target: Target, out: AgentEditResult): string =>
  out.changed ? withDetail(`Guardado ${out.file}: ${out.summary}. ${savedNote(target)}`, out.detail) : unchanged(out);
