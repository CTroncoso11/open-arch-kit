import { readFileSync, writeFileSync } from 'node:fs';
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
import { filesTexts } from './i18n/files.js';
import { convertTexts } from './i18n/convert.js';
import { isJsonObject, toJson } from './json-value.js';
import { canRead, readDiagram } from 'oak-format/engine/read-diagram.js';
import { readSource } from './read-source.js';
import { foundFormat, foundText, writeSource } from './write-source.js';
import type { ArchInput } from './convert/shared.js';

interface MapResult {
  discovery: Discovery;
  spec: ArchInput;
  /** The spec as file text: .oak when the target ends in .oak, JSON otherwise. */
  text: string;
  summary: string;
}

interface DriftResult {
  report: DriftReport;
  summary: string;
  /** What the summary says of a reading that was cut short. */
  warnings: string[];
  /** Set when the diagram was rewritten to match the code. */
  updated?: string;
}

function specText(spec: ArchInput, file?: string): string {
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
  if (ext !== '.json' && ext !== '.oak') throw new Error(filesTexts().notComparable(path));
  const src = readSource(path);
  src.check(readDiagram);
  if (!isArchInput(src.data)) throw new Error(`${path}: no es un diagrama de arquitectura.`);
  return src.data;
}

/**
 * Compares a committed architecture diagram with the code; with `write`, updates the diagram to match. When the limit of
 * files cut the reading, what was not read looks gone, so nothing is written.
 */
export async function checkDrift(dir: string, diagramPath: string, opts: DiscoverOptions & { write?: boolean } = {}): Promise<DriftResult> {
  const diagram = readArchDiagram(diagramPath);
  const discovery = await discover(dir, opts);
  const report = driftReport(diagram, discovery);
  const texts = convertTexts().scan;
  const cut = discovery.truncated ? [texts.cut(discovery.scanned), ...(opts.write && !report.clean ? [texts.notWritten(diagramPath)] : [])] : [];
  const summary = [formatDrift(report), ...cut].join('\n');
  if (!opts.write || report.clean || discovery.truncated) return { report, summary, warnings: cut };
  // Over its own text, so that a .json keeps the format that a person gave it.
  writeFileSync(diagramPath, writeSource(toJson(applyDrift(diagram, discovery)), foundFormat(diagramPath), readFileSync(diagramPath, 'utf8')), 'utf8');
  return { report, summary, warnings: cut, updated: diagramPath };
}
