import { posix } from 'node:path';
import type { z } from 'zod';
import type { ArchSpecSchema } from 'oak-format/engine/types.js';
import { countLabel } from '../model/diff.js';
import type { ArchInput } from '../convert/shared.js';

/** A key of the `TECH` catalogue (`tech` of oak-format). */
export type TechKey = string;

/** A file of the scanned repository. `path` is POSIX and relative to the repo root. */
export interface SourceFile {
  path: string;
  content: string;
}

/** A line of code that proves a finding. `text` is trimmed, with collapsed whitespace, at most 160 chars. */
export interface Evidence {
  file: string;
  line: number;
  text: string;
}

export type PartKind = 'app' | 'library' | 'module' | 'store' | 'queue' | 'external';

export interface DiscoveredPart {
  id: string;
  source: string;
  title: string;
  kind: PartKind;
  tech?: TechKey;
  files: number;
  group?: string;
  evidence: Evidence[];
}

export type LinkLabel = 'imports' | 'uses' | 'depends on' | 'calls';

export interface DiscoveredLink {
  from: string;
  to: string;
  label: LinkLabel;
  evidence: Evidence[];
}

/** How many cores read the files, and how many the computer lets this program use. */
export interface Cores {
  used: number;
  available: number;
}

export interface Discovery {
  name: string;
  parts: DiscoveredPart[];
  links: DiscoveredLink[];
  scanned: number;
  cores: Cores;
  truncated: boolean;
}

export interface DiscoverOptions {
  depth?: 'packages' | 'modules';
  maxFiles?: number;
  name?: string;
}

export const EXTERNAL_GROUP = 'external';
export const ROOT_DIR = '.';
const MAX_TEXT = 160;
const MAX_EVIDENCE = 5;

export function evidence(file: string, line: number, raw: string): Evidence {
  const text = raw.trim().replace(/\s+/g, ' ');
  return { file, line, text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text };
}

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byEvidence = (a: Evidence, b: Evidence): number => byText(a.file, b.file) || a.line - b.line;

/** De-duplicated by `file:line`, sorted by file then line, at most 5. */
export function mergeEvidence(list: Evidence[]): Evidence[] {
  const seen = new Set<string>();
  return [...list]
    .sort(byEvidence)
    .filter((e) => {
      const key = `${e.file}:${e.line}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_EVIDENCE);
}

export const evidenceRef = (e: Evidence): string => `${e.file}:${e.line}`;

export const toPosix = (path: string): string => path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
export const dirOf = (path: string): string => posix.dirname(path);
export const baseName = (path: string): string => posix.basename(path);
export const joinPath = (dir: string, rel: string): string => posix.join(dir, rel);
export const isUnder = (path: string, dir: string): boolean => dir === ROOT_DIR || path === dir || path.startsWith(`${dir}/`);
export const stripScope = (name: string): string => name.replace(/^@[^/]+\//, '');
export const isOutside = (path: string): boolean => path === '..' || path.startsWith('../') || path.startsWith('/');

/** An id piece for a repository part (folder or package): keeps `.` and `_`, unlike the file-name `slug` of api.ts. */
export function partSlug(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9_.]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return s || 'parte';
}

/** Returns `base`, or `base-2`, `base-3`… (with `sep`) the first one not in `taken`, and reserves it. */
export function uniqueId(base: string, taken: Set<string>, sep = '-'): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${sep}${n}`;
  taken.add(id);
  return id;
}

export function firstLine(file: SourceFile): Evidence {
  const lines = file.content.split(/\r?\n/);
  const index = Math.max(
    0,
    lines.findIndex((l) => l.trim() !== ''),
  );
  return evidence(file.path, index + 1, lines[index] ?? '');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
