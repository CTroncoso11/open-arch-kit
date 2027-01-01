import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { Doc } from '../doc-text.js';
import { nameFrom } from 'oak-format/engine/names.js';
import type { SourceFormat } from '../source.js';
import { inlineFormat, openData, openText } from './all-problems.js';

/** A diagram inside the call. */
export const InlineSource = {
  spec: z.record(z.string(), z.unknown()).optional().describe('Inline JSON spec (see the tool guide).'),
  text: z
    .string()
    .optional()
    .describe('Diagram as text: .oak language (guide topic "dsl"), Mermaid, D2, Structurizr or Excalidraw (JSON). The format is detected automatically.'),
};

export const SpecSource = {
  ...InlineSource,
  path: z.string().optional().describe('Absolute path to a .json, .oak, .mmd, .d2, .dsl or .excalidraw file (alternative to spec/text).'),
};

interface SourceArgs {
  spec?: Record<string, unknown>;
  text?: string;
  path?: string;
}

export interface Source extends Pick<Doc, 'data' | 'losses' | 'check'> {
  /** The error to throw for a failure found after check (while rendering), placed on its line when there is a text. */
  fail: (err: unknown) => unknown;
  baseDir: string;
  name?: string;
  /** The language of an inline text or of a file; undefined for a spec. */
  format?: SourceFormat;
}

/** The diagram a tool receives: inline spec, text in any supported format, or a file. */
export function source(args: SourceArgs): Source {
  if (args.path) {
    const text = readFileSync(args.path, 'utf8');
    return { ...openText(text, args.path), baseDir: dirname(resolve(args.path)), name: nameFrom(args.path) };
  }
  if (args.text !== undefined) return { ...openText(args.text, 'text', inlineFormat(args.text)), name: undefined, baseDir: process.cwd() };
  if (args.spec) return { ...openData(args.spec), losses: [], baseDir: process.cwd() };
  throw new Error('Pass spec (inline JSON) or text (.oak, Mermaid, D2, Structurizr, Excalidraw), or path (a file) if the tool has it.');
}
