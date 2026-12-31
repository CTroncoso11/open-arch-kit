import { hasManualPath, type PathFields } from 'oak-format/engine/render/route.js';
import type { Direction, EdgeMotion, EdgeRoute, EdgeStyle, Effects, NodePaint, TextStyle } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { convertTexts } from '../../i18n/convert.js';
import type { Point } from 'oak-format/engine/model/model.js';

const SAFE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Maps spec ids to Mermaid-safe ids; renamed ids are reported once through `report`. */
export class MermaidIds {
  private readonly map = new Map<string, string>();
  private readonly renamed: string[] = [];

  constructor(ids: Iterable<string>, reserved: readonly string[] = []) {
    const all = [...new Set(ids)];
    const used = new Set<string>();
    const keep = (id: string): boolean => SAFE_ID.test(id) && !reserved.includes(id);
    for (const id of all) {
      if (!keep(id)) continue;
      this.map.set(id, id);
      used.add(id);
    }
    for (const id of all) {
      if (keep(id)) continue;
      let base = reserved.includes(id) ? `${id}_` : id.replace(/[^A-Za-z0-9_]/g, '_');
      if (!/^[A-Za-z_]/.test(base)) base = `n${base}`;
      let next = base;
      for (let n = 2; used.has(next); n++) next = `${base}_${n}`;
      used.add(next);
      this.map.set(id, next);
      this.renamed.push(`${id} → ${next}`);
    }
  }

  get(id: string): string {
    return this.map.get(id) ?? id.replace(/[^A-Za-z0-9_]/g, '_');
  }

  /** Every name of the text. */
  all(): string[] {
    return [...this.map.values()];
  }

  report(losses: Losses, message: (list: string) => string = convertTexts().toMermaid.renamedIds): void {
    if (this.renamed.length > 0) losses.add(message(this.renamed.join(', ')));
  }
}

export function quote(text: string): string {
  return `"${text.replace(/"/g, '#quot;').replace(/\r?\n/g, '<br/>')}"`;
}

/** Text that goes without quotes: a `;` would end its statement and start another one. */
export const plain = (text: string): string => text.replace(/;/g, '#59;');

/** One line of the text: what comes from a document cannot start a line of its own, nor a `%%{init}%%` that configures the viewer. */
const oneOutputLine = (line: string): string => line.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ').replace(/%(?=%+\{)/g, '% ');

/** The text of a diagram, where each item is one line whatever the document says. `directive` is the only one of ours. */
export const joinLines = (lines: readonly string[], directive?: string): string =>
  lines.map((line) => (line === directive ? line : oneOutputLine(line))).join('\n');

export function frontMatter(title: string | undefined): string[] {
  if (title === undefined) return [];
  const value = /[:#[\]{}"'&*!|>%@`,]|^\s|\s$/.test(title) ? JSON.stringify(title) : title;
  return ['---', `title: ${value}`, '---'];
}

/**
 * How much of the look goes to the text: nothing of the boxes (`none`), what each box says by itself (`own`, for a file
 * without `format`), or the styles too (`styles`), where one loss of `MermaidLook` names all that does not pass.
 */
export type LookMode = 'none' | 'own' | 'styles';

type Link = PathFields & EdgeMotion;

interface BaseFields {
  kicker?: string;
  lead?: string;
  aspect?: number;
  direction?: Direction;
  positions?: Record<string, Point>;
  shapes?: readonly unknown[];
  comments?: readonly unknown[];
  edges?: readonly Link[];
  relations?: readonly Link[];
}

export function baseLosses(spec: BaseFields, losses: Losses, directionSupported: boolean, mode: LookMode = 'none'): void {
  const links = [...(spec.edges ?? []), ...(spec.relations ?? [])];
  if (links.some(hasManualPath)) losses.add(convertTexts().toMermaid.manualPath);
  if (mode !== 'styles' && links.some((e) => e.motion !== undefined || e.speed !== undefined)) losses.add(convertTexts().toMermaid.motion);
  if (spec.kicker !== undefined) losses.add(convertTexts().toMermaid.kicker);
  if (spec.lead !== undefined) losses.add(convertTexts().toMermaid.lead);
  if (spec.aspect !== undefined) losses.add(convertTexts().toMermaid.aspect);
  if (!directionSupported && spec.direction !== undefined) losses.add(convertTexts().toMermaid.direction);
  if (spec.positions !== undefined && Object.keys(spec.positions).length > 0) losses.add(convertTexts().toMermaid.positions);
  if (spec.shapes !== undefined && spec.shapes.length > 0) losses.add(convertTexts().toMermaid.shapes);
  if (spec.comments !== undefined && spec.comments.length > 0) losses.add(convertTexts().toMermaid.comments);
}

export function statusLoss(status: string | undefined, losses: Losses): void {
  if (status !== undefined) losses.add(convertTexts().toMermaid.status);
}

export const indent = (depth: number): string => '  '.repeat(depth);

/** Double-quoted attribute value; inner double quotes become single quotes. */
export const str = (s: string): string => `"${s.replace(/"/g, "'").replace(/\r?\n/g, ' ')}"`;

export function routeLoss(route: EdgeRoute | undefined, losses: Losses, mode: LookMode): void {
  if (mode !== 'styles' && route !== undefined && route !== 'ortho') losses.add(convertTexts().toMermaid.route);
}

/** For Mermaid diagrams without per-link styles: reports each connector style field once. */
export function edgeStyleLosses(edges: readonly EdgeStyle[], losses: Losses, mode: LookMode): void {
  if (mode === 'styles') return;
  for (const e of edges) {
    routeLoss(e.route, losses, mode);
    if (e.line !== undefined || e.weight !== undefined || e.color !== undefined) losses.add(convertTexts().toMermaid.edgeStyle);
  }
}

export function paintLoss(n: NodePaint & TextStyle & Effects, losses: Losses, mode: LookMode): void {
  if (mode === 'styles') return;
  const otherText = n.font !== undefined || n.fontSize !== undefined || n.align !== undefined || n.valign !== undefined;
  if (mode === 'own' && otherText) losses.add(convertTexts().mermaidStyles.otherText);
  if (mode === 'none' && (otherText || n.textColor !== undefined)) losses.add(convertTexts().toMermaid.textStyle);
  if (mode === 'none' && (n.fill !== undefined || n.stroke !== undefined)) losses.add(convertTexts().toMermaid.paint);
  if (n.shadow !== undefined || n.rotate !== undefined) losses.add(convertTexts().toMermaid.effects);
}
