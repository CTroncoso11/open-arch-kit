import { basename, resolve } from 'node:path';
import { TECH } from 'oak-format/engine/tech.js';
import type { FileFacts } from './imports.js';
import { collectLinks, depSource, prepareCompose, type Graph } from './links.js';
import { parseManifest } from './manifests.js';
import {
  EXTERNAL_GROUP,
  ROOT_DIR,
  byText,
  dirOf,
  mergeEvidence,
  partSlug,
  toPosix,
  uniqueId,
  type Cores,
  type DiscoverOptions,
  type Discovery,
  type SourceFile,
} from './model.js';
import { buildPackages, buildParts, type PartDraft } from './parts.js';
import { scanFiles } from './scan-pool.js';
import { serviceKind } from './services.js';
import { DEFAULT_MAX_FILES, isProductionSource, readRepo, scanOrder } from './walk.js';

export type {
  DiscoverOptions,
  DiscoveredLink,
  DiscoveredPart,
  Discovery,
  Evidence,
  LinkLabel,
  PartKind,
  SourceFile,
  TechKey,
} from './model.js';
export { applyDrift, driftReport, formatDrift, type DriftReport } from './drift.js';
export { formatDiscovery, toArchSpec, visibleParts } from './emit.js';
export { readRepo } from './walk.js';

function rootName(files: SourceFile[]): string | undefined {
  return files
    .filter((f) => dirOf(f.path) === ROOT_DIR)
    .map(parseManifest)
    .find((m) => m?.name !== undefined)?.name;
}

function depParts(graph: Graph): PartDraft[] {
  return [...graph.deps].map(([tech, evidence]) => ({
    source: depSource(tech),
    title: TECH.get(tech)?.title ?? tech,
    kind: serviceKind(tech),
    tech,
    files: 0,
    group: EXTERNAL_GROUP,
    evidence: mergeEvidence(evidence),
  }));
}

async function scanSources(files: SourceFile[]): Promise<{ facts: Map<string, FileFacts>; cores: Cores }> {
  const sources = files.filter((f) => isProductionSource(f.path));
  const { facts, cores } = await scanFiles(sources);
  return { facts: new Map(facts.map((found, i) => [sources[i]?.path ?? '', found])), cores };
}

/** Finds the parts of a repository and the links between them, from its files. No file I/O: only the parser grammars are loaded. */
export async function discoverFiles(input: SourceFile[], opts: DiscoverOptions = {}): Promise<Discovery> {
  const max = opts.maxFiles ?? DEFAULT_MAX_FILES;
  const ordered = scanOrder(
    input.map((f) => ({ path: toPosix(f.path), content: f.content })),
    (f) => f.path,
  );
  const files = ordered.slice(0, max).sort((a, b) => byText(a.path, b.path));
  const name = opts.name ?? rootName(files) ?? 'repo';
  const { facts, cores } = await scanSources(files);
  const index = buildPackages(files, name);
  const compose = prepareCompose(files, index);
  const layout = buildParts(index, opts.depth ?? 'modules', facts);
  const graph = collectLinks(files, index, layout, facts, compose);

  const drafts = [...layout.parts, ...depParts(graph)].sort((a, b) => byText(a.source, b.source));
  const taken = new Set<string>();
  const idOf = new Map(drafts.map((p) => [p.source, uniqueId(partSlug(p.source === ROOT_DIR ? name : p.source), taken)]));
  const id = (source: string): string => idOf.get(source) ?? partSlug(source);
  return {
    name,
    parts: drafts.map((p) => ({ id: id(p.source), ...p, evidence: mergeEvidence(p.evidence) })),
    links: graph.links
      .map((l) => ({ from: id(l.from), to: id(l.to), label: l.label, evidence: mergeEvidence(l.evidence) }))
      .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to)),
    scanned: files.length,
    cores,
    truncated: ordered.length > max,
  };
}

/** Reads the repository at `dir` and runs `discoverFiles`. The name defaults to the root manifest name, then the folder name. */
export async function discover(dir: string, opts: DiscoverOptions = {}): Promise<Discovery> {
  const read = await readRepo(dir, { maxFiles: opts.maxFiles });
  const name = opts.name ?? rootName(read.files) ?? basename(resolve(dir));
  const found = await discoverFiles(read.files, { ...opts, name });
  return { ...found, truncated: found.truncated || read.truncated };
}
