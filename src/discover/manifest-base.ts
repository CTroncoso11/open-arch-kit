import type { Lang } from './imports.js';
import { evidence, isRecord, type Evidence, type SourceFile } from './model.js';

export interface DeclaredDep {
  name: string;
  evidence: Evidence;
}

/** A dependency on another package of the repo: by folder (`ProjectReference`, Cargo `path`) or by package name. */
export interface DeclaredRef {
  dir?: string;
  name?: string;
  evidence: Evidence;
}

/** A namespace prefix served by a folder (composer `autoload.psr-4`). */
export interface NamespaceRoot {
  prefix: string;
  dir: string;
}

/** What a package manifest says. */
export interface PackageManifest {
  lang: Lang;
  name?: string;
  /** Runtime dependencies: the ones that can point at a data or messaging service. */
  deps: DeclaredDep[];
  /** Every declared dependency name, dev and peer included, to recognise the framework. */
  allDeps: string[];
  refs?: DeclaredRef[];
  namespaceRoots?: NamespaceRoot[];
  runs?: Evidence;
  workspaceRoot: boolean;
  goModule?: string;
  evidence: Evidence;
}

export type Lines = string[];

export const splitLines = (content: string): Lines => content.split(/\r?\n/);

export function lineEvidence(file: SourceFile, lines: Lines, test: (line: string) => boolean): Evidence {
  const index = Math.max(0, lines.findIndex(test));
  return evidence(file.path, index + 1, lines[index] ?? '');
}

export function readJsonObject(file: SourceFile): Record<string, unknown> | undefined {
  try {
    const data: unknown = JSON.parse(file.content);
    return isRecord(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

/** Evidence of the first line that holds `"key":` in a JSON file. */
export function jsonKeyLine(file: SourceFile): (key: string) => Evidence {
  const lines = splitLines(file.content);
  return (key) => lineEvidence(file, lines, (l) => new RegExp(`"${escapeRe(key)}"\\s*:`).test(l));
}

export const keysOf = (value: unknown): string[] => (isRecord(value) ? Object.keys(value) : []);
export const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One entry per line that matches `re`; the first capture group is the name. */
export function depsByLine(file: SourceFile, lines: Lines, re: RegExp): DeclaredDep[] {
  return lines.flatMap((line, i): DeclaredDep[] => {
    const name = re.exec(line)?.[1];
    return name ? [{ name, evidence: evidence(file.path, i + 1, line) }] : [];
  });
}

export function basicManifest(file: SourceFile, lang: Lang, deps: DeclaredDep[], extra: Partial<PackageManifest> = {}): PackageManifest {
  const lines = splitLines(file.content);
  return { lang, deps, allDeps: deps.map((d) => d.name), workspaceRoot: false, evidence: evidence(file.path, 1, lines[0] ?? ''), ...extra };
}
