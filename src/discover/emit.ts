import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import { drawIn, word } from 'oak-format/engine/render/lang.js';
import type { EdgeKind } from 'oak-format/engine/types.js';
import {
  EXTERNAL_GROUP,
  byText,
  evidenceRef,
  partSlug,
  stripScope,
  uniqueId,
  type DiscoveredLink,
  type DiscoveredPart,
  type Discovery,
  type LinkLabel,
} from './model.js';
import type { ArchInput } from '../convert/shared.js';
import { discoverTexts } from '../i18n/discover.js';
import { countLabel } from '../model/diff.js';

export type NodeInput = NonNullable<ArchInput['nodes']>[number];
export type ZoneInput = NonNullable<ArchInput['zones']>[number];
export type EdgeInput = ArchInput['edges'][number];

const HIDE_ABOVE = 40;
const EXTERNAL_TITLE = 'Servicios';
const ROOT_MARK = '(raíz)';
/** How each kind of link reads on the canvas; `word` gives it in the language of the diagram. */
const LINK_TEXT: Record<LinkLabel, string> = { imports: 'importa', uses: 'usa', calls: 'llama a', 'depends on': 'depende de' };
/** Imports are the common case, so their edges go without a label. */
const EDGE_STYLE: Record<LinkLabel, { kind: EdgeKind; labeled: boolean }> = {
  imports: { kind: 'flow', labeled: false },
  uses: { kind: 'sync', labeled: true },
  calls: { kind: 'sync', labeled: true },
  'depends on': { kind: 'plain', labeled: true },
};
const isDepPart = (part: DiscoveredPart): boolean => part.source.startsWith('dep:');

/** The parts `toArchSpec` draws: with more than 40 parts, libraries and modules without links are left out. */
export function visibleParts(d: Discovery): DiscoveredPart[] {
  if (d.parts.length <= HIDE_ABOVE) return d.parts;
  const linked = new Set(d.links.flatMap((l) => [l.from, l.to]));
  return d.parts.filter((p) => (p.kind !== 'library' && p.kind !== 'module') || linked.has(p.id));
}

export function nodeFor(part: DiscoveredPart, id: string = part.id): NodeInput {
  return {
    id,
    title: part.title.replace(ROOT_MARK, word(ROOT_MARK)),
    ...(part.tech !== undefined && { tech: part.tech }),
    source: part.source,
    ...(!isDepPart(part) && { lines: [countLabel(part.files, word('archivo'), word('archivos'))] }),
    ...(part.kind === 'external' && { variant: 'ext' as const }),
  };
}

export function edgeFor(link: Pick<DiscoveredLink, 'label' | 'evidence'>, from: string, to: string): EdgeInput {
  const style = EDGE_STYLE[link.label];
  return {
    from,
    to,
    ...(style.labeled && { label: word(LINK_TEXT[link.label]) }),
    kind: style.kind,
    evidence: link.evidence.map(evidenceRef),
  };
}

/** An architecture diagram (input for `ArchSpecSchema`) of what `discover` found, written in `lang`. */
export const toArchSpec = (d: Discovery, lang?: DrawLang): ArchInput => drawIn(lang, () => archSpec(d, lang));

function archSpec(d: Discovery, lang: DrawLang | undefined): ArchInput {
  const parts = visibleParts(d);
  const ids = new Set(parts.map((p) => p.id));
  const taken = new Set(ids);
  const groups = new Map<string, DiscoveredPart[]>();
  for (const p of parts) if (p.group !== undefined) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const order = [...groups.keys()].sort((a, b) => Number(a === EXTERNAL_GROUP) - Number(b === EXTERNAL_GROUP) || byText(a, b));
  const zones: ZoneInput[] = order.map((group) => ({
    id: uniqueId(`zone-${partSlug(group)}`, taken),
    title: group === EXTERNAL_GROUP ? word(EXTERNAL_TITLE) : stripScope(group),
    kind: 'plain',
    nodes: (groups.get(group) ?? []).map((p) => nodeFor(p)),
  }));
  return {
    type: 'architecture',
    ...(lang && { lang }),
    direction: 'right',
    title: `${d.name} · ${word('mapa del código')}`,
    lead: word('Generado por Oak. Revísalo antes de guardarlo.'),
    iconColor: 'theme',
    zones,
    nodes: parts.filter((p) => p.group === undefined).map((p) => nodeFor(p)),
    edges: d.links.filter((l) => ids.has(l.from) && ids.has(l.to)).map((l) => edgeFor(l, l.from, l.to)),
  };
}

/** A short summary: parts by kind, links and files read. */
export function formatDiscovery(d: Discovery): string {
  const texts = discoverTexts();
  const kinds = Object.entries(texts.kinds).flatMap(([kind, [one, many]]) => {
    const n = d.parts.filter((p) => p.kind === kind).length;
    return n > 0 ? [countLabel(n, one, many)] : [];
  });
  const lines = [
    `${d.name}: ${countLabel(d.parts.length, ...texts.parts)}${kinds.length > 0 ? ` (${kinds.join(', ')})` : ''}, ` +
      `${countLabel(d.links.length, ...texts.connections)}, ${countLabel(d.scanned, ...texts.filesRead)}.`,
  ];
  const hidden = d.parts.length - visibleParts(d).length;
  if (hidden > 0) lines.push(texts.hidden(countLabel(hidden, ...texts.loose)));
  if (d.truncated) lines.push(texts.cut);
  return lines.join('\n');
}
