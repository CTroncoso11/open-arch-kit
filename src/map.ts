import { writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import {
  applyDrift,
  discover,
  driftReport,
  formatDiscovery,
  formatDrift,
  toArchSpec,
  type DiscoverOptions,
  type Discovery,
  type DriftReport,
} from './discover/index.js';
import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import { isJsonObject } from './json-value.js';
import { canRead, readDiagram } from 'oak-format/engine/read-diagram.js';
import { readSource } from './read-source.js';
import { foundFormat, foundText } from './write-source.js';
import type { ArchInput } from './convert/shared.js';

export interface MapResult {
  discovery: Discovery;
  spec: ArchInput;
  /** The spec as file text: .oak when the target ends in .oak, JSON otherwise. */
  text: string;
  summary: string;
}

export interface DriftResult {
  report: DriftReport;
  summary: string;
  /** Set when the diagram was rewritten to match the code. */
  updated?: string;
}

export function specText(spec: ArchInput, file?: string): string {
  return foundText(spec, foundFormat(file));
}

/** Draws the architecture of a repository; with `outPath`, saves it as .json or .oak. */
export async function mapRepo(dir: string, opts: DiscoverOptions & { outPath?: string; lang?: DrawLang } = {}): Promise<MapResult> {
  const discovery = await discover(dir, opts);
  const spec = toArchSpec(discovery, opts.lang);
  const text = specText(spec, opts.outPath);
  if (opts.outPath) writeFileSync(opts.outPath, text, 'utf8');
  return { discovery, spec, text, summary: formatDiscovery(discovery) };
}

function isArchInput(data: unknown): data is ArchInput {
  return isJsonObject(data) && data.type === 'architecture' && canRead(data);
}

function readArchDiagram(path: string): ArchInput {
  const ext = extname(path).toLowerCase();
  if (ext !== '.json' && ext !== '.oak') throw new Error(`${path}: el diagrama para comparar debe ser .json o .oak.`);
  const src = readSource(path);
  src.check(readDiagram);
  if (!isArchInput(src.data)) throw new Error(`${path}: no es un diagrama de arquitectura.`);
  return src.data;
}

/** Compares a committed architecture diagram with the code; with `write`, updates the diagram to match. */
export async function checkDrift(dir: string, diagramPath: string, opts: DiscoverOptions & { write?: boolean } = {}): Promise<DriftResult> {
  const diagram = readArchDiagram(diagramPath);
  const discovery = await discover(dir, opts);
  const report = driftReport(diagram, discovery);
  const summary = formatDrift(report);
  if (!opts.write || report.clean) return { report, summary };
  writeFileSync(diagramPath, specText(applyDrift(diagram, discovery), diagramPath), 'utf8');
  return { report, summary, updated: diagramPath };
}
