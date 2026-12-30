import type { ClassRelationKind, Direction } from 'oak-format/engine/types.js';
import { type ClassInput, IdPool, type Losses, pick, toId, unquote } from '../shared.js';
import { CLASS_REF, MermaidStyles } from './class-defs.js';
import { baseFields, decodeText, directionOf, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

export type ClassItemInput = ClassInput['classes'][number];
export type RelationInput = NonNullable<ClassInput['relations']>[number];
export type NamespaceInput = NonNullable<ClassInput['namespaces']>[number];

interface Item extends ClassItemInput {
  attributes: string[];
  methods: string[];
}

const NAME = String.raw`([\w-]{1,${NAME_MAX}})(?:~([^~]*)~)?`;
const RELATION = new RegExp(
  String.raw`^${NAME}\s*(?:"([^"]*)"\s*)?(<\||\*|o|<)?(--|\.\.)(\|>|\*|o(?![\w-])|>)?\s*(?:"([^"]*)"\s*)?${NAME}\s*(?::\s*(.*))?$`,
);
const CLASS_DECL = new RegExp(String.raw`^class\s+${NAME}\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*(?:${CLASS_REF})?\s*(\{)?\s*(\})?\s*$`);
const STYLED = new RegExp(String.raw`^([\w-]+?)${CLASS_REF}$`);

const MARKER_KIND: Record<string, ClassRelationKind> = { '<|': 'inheritance', '|>': 'inheritance', '*': 'composition', o: 'aggregation', '<': 'association', '>': 'association' };

const generic = (s: string): string => s.replace(/~([^~]*)~/g, '<$1>');

export function importClass(src: MermaidSource, losses: Losses): ClassInput {
  const pool = new IdPool();
  const classes = new Map<string, Item>();
  /** The name in Mermaid of each class. */
  const raws = new Map<string, string>();
  const inNamespace = new Set<string>();
  const styles = new MermaidStyles(losses);
  const relations: RelationInput[] = [];
  const namespaces: (NamespaceInput & { classes: string[] })[] = [];
  let ns: (NamespaceInput & { classes: string[] }) | undefined;
  let open: Item | undefined;
  let direction: Direction | undefined;

  const cls = (raw: string, generics?: string): Item => {
    const id = pool.id(raw, 'c');
    let c = classes.get(id);
    if (!c) {
      c = { id, attributes: [], methods: [] };
      if (id !== raw) c.label = raw;
      classes.set(id, c);
      raws.set(id, raw);
    }
    if (generics !== undefined && c.label === undefined) c.label = `${raw}<${generics}>`;
    if (ns && !inNamespace.has(id)) {
      inNamespace.add(id);
      ns.classes.push(id);
    }
    return c;
  };

  const member = (c: Item, text: string): void => {
    const t = generic(text.trim());
    if (!t) return;
    const stereo = /^<<(.+)>>$/.exec(t);
    if (stereo) c.stereotype = stereo[1]?.trim();
    else if (t.includes('(')) c.methods.push(t);
    else c.attributes.push(t);
  };

  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    if (open) {
      if (line === '}') {
        open = undefined;
        continue;
      }
      member(open, line);
      continue;
    }
    if (line === '}') {
      ns = undefined;
      continue;
    }
    const nsOpen = /^namespace\s+([\w.-]+)\s*\{$/.exec(line);
    if (nsOpen) {
      const raw = nsOpen[1] ?? '';
      ns = { id: pool.fresh(toId(raw, 'ns')), title: raw, classes: [] };
      namespaces.push(ns);
      continue;
    }
    const decl = CLASS_DECL.exec(line);
    if (decl) {
      const c = cls(decl[1] ?? '', decl[2]);
      if (decl[3]) c.label = oneLine(decodeText(unquote(decl[3])));
      if (decl[4]) styles.use(decl[1] ?? '', decl[4]);
      if (decl[5] && !decl[6]) open = c;
      continue;
    }
    if (styles.read(line, 'cssClass')) continue;
    const styled = STYLED.exec(line);
    if (styled?.[1] && styled[2]) {
      cls(styled[1]);
      styles.use(styled[1], styled[2]);
      continue;
    }
    const rel = RELATION.exec(line);
    if (rel) {
      const left = cls(rel[1] ?? '', rel[2]);
      const right = cls(rel[8] ?? '', rel[9]);
      const lm = rel[4];
      const rm = rel[6];
      const dashed = rel[5] === '..';
      if (lm && rm) losses.add(convertTexts().classDiagram.doubleMarkers);
      const marker = rm ?? lm;
      const decoratedLeft = rm === undefined && lm !== undefined;
      let kind: ClassRelationKind = marker ? (pick(MARKER_KIND, marker) ?? 'association') : dashed ? 'dependency' : 'association';
      if (dashed && kind === 'inheritance') kind = 'implementation';
      else if (dashed && kind === 'association') kind = 'dependency';
      else if (dashed && (kind === 'composition' || kind === 'aggregation')) losses.add(convertTexts().classDiagram.dashedWholes);
      const wholeIsFrom = kind === 'composition' || kind === 'aggregation';
      const swap = wholeIsFrom ? marker !== undefined && !decoratedLeft : decoratedLeft;
      const [from, to, fromCard, toCard] = swap ? [right, left, rel[7], rel[3]] : [left, right, rel[3], rel[7]];
      const r: RelationInput = { from: from.id, to: to.id };
      if (kind !== 'association') r.kind = kind;
      if (fromCard) r.fromCard = fromCard;
      if (toCard) r.toCard = toCard;
      const label = oneLine(decodeText(rel[10] ?? ''));
      if (label) r.label = label;
      relations.push(r);
      continue;
    }
    const annotation = /^<<(.+)>>\s*([\w-]+)$/.exec(line);
    if (annotation) {
      cls(annotation[2] ?? '').stereotype = annotation[1]?.trim();
      continue;
    }
    const short = /^([\w-]+)\s*:\s*(.+)$/.exec(line);
    if (short) {
      member(cls(short[1] ?? ''), short[2] ?? '');
      continue;
    }
    const dir = /^direction\s+(\w+)$/.exec(line);
    if (dir) {
      direction = directionOf(dir[1], losses);
      continue;
    }
    if (/^note\b/.test(line)) {
      losses.add(convertTexts().classDiagram.notes);
      continue;
    }
    if (/^(click|link|callback)\b/.test(line)) {
      losses.add(convertTexts().classDiagram.interactions);
      continue;
    }
    losses.skipped(line);
  }

  if (classes.size === 0) throw new Error(convertTexts().classDiagram.noClasses);
  const spec: ClassInput = {
    type: 'class',
    ...baseFields(src),
    ...styles.definitions(),
    classes: [...classes.values()].map(({ attributes, methods, ...c }) => ({
      ...c,
      ...(attributes.length > 0 ? { attributes } : {}),
      ...(methods.length > 0 ? { methods } : {}),
      ...styles.box(raws.get(c.id) ?? c.id),
    })),
    relations,
  };
  styles.report();
  const used = namespaces.filter((n) => n.classes.length > 0);
  if (used.length > 0) spec.namespaces = used;
  if (direction) spec.direction = direction;
  return spec;
}
