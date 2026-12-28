import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { Doc } from '../doc-text.js';
import { nameFrom } from 'oak-format/engine/names.js';
import type { SourceFormat } from '../source.js';
import { inlineFormat, openData, openText } from './all-problems.js';

/** A diagram inside the call. */
export const InlineSource = {
  spec: z.record(z.string(), z.unknown()).optional().describe('Spec JSON en línea (ver tool guide).'),
  text: z
    .string()
    .optional()
    .describe('Diagrama como texto: lenguaje .oak (guide topic "dsl"), Mermaid, D2, Structurizr o Excalidraw (JSON). El formato se detecta solo.'),
};

export const SpecSource = {
  ...InlineSource,
  path: z.string().optional().describe('Ruta absoluta a un archivo .json, .oak, .mmd, .d2, .dsl o .excalidraw (alternativa a spec/text).'),
};

export interface SourceArgs {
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
  if (args.text !== undefined) return { ...openText(args.text, 'texto', inlineFormat(args.text)), name: undefined, baseDir: process.cwd() };
  if (args.spec) return { ...openData(args.spec), losses: [], baseDir: process.cwd() };
  throw new Error('Pasa spec (JSON en línea) o text (.oak, Mermaid, D2, Structurizr, Excalidraw), o path (archivo) si la tool lo tiene.');
}
