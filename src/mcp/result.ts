import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ZodError } from 'zod';
import type { LookIssue } from 'oak-format/engine/read-diagram.js';
import { SourceError } from '../source.js';
import { fixesFor } from './fixes.js';
import { PanelRefusal } from './panel-refusal.js';
import { Refused } from './refused.js';

/** What a tool answers: data with names in English, and no sentences around it. */
export type Data = Readonly<Record<string, unknown>>;

/** What could not be taken to another format; nothing when all of it was. */
export const lostIn = (losses: readonly string[]): { lost?: readonly string[] } => (losses.length > 0 ? { lost: losses } : {});

/** What the drawing left out of the file, and what it could not show well. */
export function warningsOf(notices: readonly LookIssue[], warnings: readonly string[] = []): { warnings?: { path?: string; message: string }[] } {
  const all = [...notices.map(({ path, message }) => ({ path: path.join('.'), message })), ...warnings.map((message) => ({ message }))];
  return all.length > 0 ? { warnings: all } : {};
}

/** The same data for a program and, as text, for the clients that only read text. */
export function ok(data: Data, png?: Buffer): CallToolResult {
  const text = JSON.stringify(data);
  const content: CallToolResult['content'] = [{ type: 'text', text }];
  if (png) content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
  return { content, structuredContent: JSON.parse(text) };
}

/** A message repeats what the agent wrote, and that can be a whole file in one name. */
const MESSAGE_MAX = 2000;
const short = (text: string): string => (text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX)}…` : text);

interface ToolProblem {
  line?: number;
  col?: number;
  path?: string;
  message: string;
}

function problemsOf(err: unknown): ToolProblem[] {
  if (err instanceof SourceError) {
    return err.diagnostics.map(({ line, col, path, message }) => ({ ...(err.hasLines ? { line, col } : {}), ...(path ? { path } : {}), message: short(message) }));
  }
  if (err instanceof PanelRefusal) return err.diagnostics.map(({ line, col, path, message }) => ({ line, col, ...(path ? { path } : {}), message: short(message) }));
  if (err instanceof ZodError) return err.issues.map(({ path, message }) => ({ ...(path.length > 0 ? { path: path.join('.') } : {}), message: short(message) }));
  return [];
}

function codeOf(err: unknown): string {
  if (err instanceof SourceError || (err instanceof PanelRefusal && err.diagnostics.length > 0)) return 'invalid_diagram';
  if (err instanceof ZodError) return 'invalid_arguments';
  return err instanceof Refused || err instanceof PanelRefusal ? 'refused' : 'failed';
}

/** An error says what kind it is, each thing that is wrong with its place, and how to put it right. */
export function fail(err: unknown): CallToolResult {
  const problems = problemsOf(err);
  const fixes = fixesFor(err);
  const error = {
    code: codeOf(err),
    ...(problems.length > 0 ? { problems } : { message: short(err instanceof Error ? err.message : String(err)) }),
    ...(err instanceof SourceError && err.more > 0 ? { moreProblems: err.more } : {}),
    ...(fixes.length > 0 ? { fixes } : {}),
  };
  return { ...ok({ error }), isError: true };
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
