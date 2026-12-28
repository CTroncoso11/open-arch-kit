import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { formatError } from 'oak-format/engine/names.js';
import { noticeLine, type LookIssue } from 'oak-format/engine/read-diagram.js';
import { fixNote } from './fixes.js';

export const lossNote = (losses: readonly string[]): string => (losses.length > 0 ? `\n\nNo se pudo llevar:\n- ${losses.join('\n- ')}` : '');

/** What the drawing left out of the file, and what it could not show well. */
export function noticeNote(notices: readonly LookIssue[], warnings: readonly string[] = []): string {
  const lines = [...notices.map(noticeLine), ...warnings];
  return lines.length > 0 ? `\n\nAvisos:\n- ${lines.join('\n- ')}` : '';
}

export function ok(text: string, png?: Buffer): CallToolResult {
  const content: CallToolResult['content'] = [{ type: 'text', text }];
  if (png) content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
  return { content };
}

/** A message repeats what the agent wrote, and that can be a whole file in one name. */
const LINE_MAX = 2000;
const shortLines = (text: string): string => text.split('\n').map((line) => (line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)}…` : line)).join('\n');

export function fail(err: unknown): CallToolResult {
  return { content: [{ type: 'text', text: shortLines(`Error:\n${formatError(err)}${fixNote(err)}`) }], isError: true };
}

/** Runs a tool body and turns any thrown error into an MCP error result. */
export async function attempt(work: () => Promise<CallToolResult> | CallToolResult): Promise<CallToolResult> {
  try {
    return await work();
  } catch (err) {
    return fail(err);
  }
}

export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
