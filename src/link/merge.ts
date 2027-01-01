import { isJsonObject, toJson } from '../canvas-ops.js';
import { applyDrift, driftReport, toArchSpec, type Discovery } from '../discover/index.js';
import { linkTexts } from '../i18n/link.js';
import type { JsonObject } from '../sync/json-yjs.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import type { Status } from 'oak-format/engine/types.js';
import type { NodeInput, ZoneInput } from '../discover/emit.js';
import type { ArchInput, ErInput, ClassInput } from '../convert/shared.js';
import type { NamespaceInput } from '../convert/mermaid/class.js';

/** What the connector produced from the code. */
export type Generated = { kind: 'arch'; discovery: Discovery } | ({ kind: 'classes'; spec: ClassInput } | { kind: 'er'; spec: ErInput }) & {
  /** Not all the code was read, so what is missing here may still exist. */
  cut?: boolean;
};

/** Written on boxes, classes and entities the code no longer has; they are kept so nothing done by hand is lost. */
export const GONE_MARK = 'ya no está en el código';
/** Label (or label suffix) of a relation the code no longer has between two elements it still has. */
export const RELATION_GONE_MARK = '(ya no está)';
const GONE_STATUS = 'risk';

interface Item {
  id: string;
  label?: string;
  status?: Status;
}

interface Relation {
  from: string;
  to: string;
  fromColumns?: readonly string[];
  toColumns?: readonly string[];
  label?: string;
  status?: Status;
}

export function asJson(value: unknown): JsonObject {
  const json = toJson(value);
  if (!isJsonObject(json)) throw new Error(linkTexts().notObject);
  return json;
}

const isArch = (v: JsonObject): v is JsonObject & ArchInput => v.type === 'architecture' && canRead(v);
const isClass = (v: JsonObject): v is JsonObject & ClassInput => v.type === 'class' && canRead(v);
const isEr = (v: JsonObject): v is JsonObject & ErInput => v.type === 'er' && canRead(v);

/** The diagram as the generator draws it, with nothing kept from a previous version. */
export function generatedSpec(g: Generated): JsonObject {
  return asJson(g.kind === 'arch' ? toArchSpec(g.discovery) : g.spec);
}

const TYPES: Record<Generated['kind'], string> = { arch: 'architecture', classes: 'class', er: 'er' };

/** A diagram of the same type with a mistake (a colour written wrong, a newer `format`): what people did is there, but this program cannot read it. */
export const isUnreadable = (current: JsonObject, { kind }: Generated): boolean => current.type === TYPES[kind] && !canRead(current);

/**
 * `current` updated with what the code has now. Positions, styles, titles, notes and any key the generator does not
 * write are kept; new boxes, classes and links are added; what disappeared from the code stays, marked with
 * `status: 'risk'` and GONE_MARK. A document that is empty or of another type is replaced by the generated diagram,
 * and one that `isUnreadable` stays as it is. After a reading that was cut short nothing is removed nor marked.
 */
export function merge(current: JsonObject, generated: Generated): JsonObject {
  if (isUnreadable(current, generated)) return current;
  if (generated.kind === 'arch') return isArch(current) ? asJson(mergeArch(current, generated.discovery)) : generatedSpec(generated);
  if (generated.kind === 'er') return isEr(current) ? asJson(mergeEr(current, generated.spec, generated.cut)) : generatedSpec(generated);
  return isClass(current) ? asJson(mergeClasses(current, generated.spec, generated.cut)) : generatedSpec(generated);
}

function eachNodeList(spec: ArchInput, visit: (nodes: NodeInput[], zone: ZoneInput | undefined) => void): void {
  const walk = (zones: ZoneInput[] | undefined): void => {
    for (const zone of zones ?? []) {
      visit(zone.nodes ?? [], zone);
      walk(zone.zones);
    }
  };
  visit(spec.nodes ?? [], undefined);
  walk(spec.zones);
}

function zoneById(spec: ArchInput, id: string): ZoneInput | undefined {
  let found: ZoneInput | undefined;
  eachNodeList(spec, (_, zone) => {
    if (zone?.id === id) found ??= zone;
  });
  return found;
}

const markNode = (node: NodeInput): NodeInput => ({ ...node, status: GONE_STATUS, lines: [...(node.lines ?? []).filter((l) => l !== GONE_MARK), GONE_MARK] });

function unmarkNode(node: NodeInput): NodeInput {
  if (!(node.lines ?? []).includes(GONE_MARK)) return node;
  const { status, ...rest } = node;
  return { ...rest, ...(status !== GONE_STATUS && status !== undefined && { status }), lines: (node.lines ?? []).filter((l) => l !== GONE_MARK) };
}

/** `applyDrift` drops boxes the code lost; they are put back, marked, where they were, with their links and positions. */
export function mergeArch(current: ArchInput, d: Discovery): ArchInput {
  const goneIds = new Set(d.truncated ? [] : driftReport(current, d).gone.map((g) => g.id));
  const out = applyDrift(current, d);
  const sources = new Set(d.parts.map((p) => p.source));
  const unmark = (nodes: NodeInput[] | undefined): NodeInput[] | undefined =>
    nodes?.map((n) => (n.source !== undefined && sources.has(n.source) ? unmarkNode(n) : n));
  out.nodes = unmark(out.nodes);
  eachNodeList(out, (_, zone) => {
    if (zone) zone.nodes = unmark(zone.nodes);
  });

  eachNodeList(current, (nodes, zone) => {
    for (const node of nodes.filter((n) => goneIds.has(n.id))) {
      const target = zone ? zoneById(out, zone.id) : undefined;
      if (target) target.nodes = [...(target.nodes ?? []), markNode(node)];
      else out.nodes = [...(out.nodes ?? []), markNode(node)];
      const position = current.positions?.[node.id];
      if (position) out.positions = { ...out.positions, [node.id]: position };
    }
  });
  const ids = new Set<string>();
  eachNodeList(out, (nodes) => nodes.forEach((n) => ids.add(n.id)));
  const has = new Set(out.edges.map((e) => `${e.from}\u0000${e.to}`));
  for (const edge of current.edges) {
    const touchesGone = goneIds.has(edge.from) || goneIds.has(edge.to);
    if (touchesGone && ids.has(edge.from) && ids.has(edge.to) && !has.has(`${edge.from}\u0000${edge.to}`)) out.edges.push(edge);
  }
  return out;
}

const goneSuffix = ` (${GONE_MARK})`;
const isMarked = (c: Item): boolean => c.label?.endsWith(goneSuffix) === true;

function markItem<T extends Item>(c: T): T {
  return isMarked(c) ? c : { ...c, label: `${c.label ?? c.id}${goneSuffix}`, status: GONE_STATUS };
}

function unmarkItem<T extends Item>(c: T): T {
  if (!isMarked(c)) return c;
  const out = { ...c };
  const plain = c.label?.slice(0, -goneSuffix.length);
  delete out.label;
  if (c.status === GONE_STATUS) delete out.status;
  return plain !== undefined && plain !== c.id ? { ...out, label: plain } : out;
}

const relationSuffix = ` ${RELATION_GONE_MARK}`;
const isRelationMarked = (r: Relation): boolean => r.label === RELATION_GONE_MARK || r.label?.endsWith(relationSuffix) === true;

function markRelation<T extends Relation>(r: T, withStatus: boolean): T {
  if (isRelationMarked(r)) return r;
  return { ...r, label: r.label ? `${r.label}${relationSuffix}` : RELATION_GONE_MARK, ...(withStatus && { status: GONE_STATUS }) };
}

function unmarkRelation<T extends Relation>(r: T): T {
  if (!isRelationMarked(r)) return r;
  const out = { ...r };
  const plain = r.label === RELATION_GONE_MARK ? '' : (r.label?.slice(0, -relationSuffix.length) ?? '');
  delete out.label;
  if (r.status === GONE_STATUS) delete out.status;
  return plain ? { ...out, label: plain } : out;
}

/**
 * Relations matched by their two ends. Those the code still has are unmarked (and `update`d), the new ones are added,
 * and those it lost between two elements it still has (`alive`) are marked; a relation to a removed element is left
 * alone, since that element is marked already.
 */
function mergeRelations<T extends Relation>(
  current: T[],
  generated: T[],
  alive: Set<string>,
  withStatus: boolean,
  update: (cur: T, gen: T) => T = (cur) => cur,
  id: (r: Relation) => string = (r) => `${r.from}\u0000${r.to}`,
): T[] {
  const genById = new Map(generated.map((r) => [id(r), r]));
  const curIds = new Set(current.map(id));
  const kept = current.map((r) => {
    const gen = genById.get(id(r));
    if (gen) return update(unmarkRelation(r), gen);
    return alive.has(r.from) && alive.has(r.to) ? markRelation(r, withStatus) : r;
  });
  return [...kept, ...generated.filter((r) => !curIds.has(id(r)))];
}

/** The elements whose lost relations are marked: none when the reading was cut short. */
const alive = (generated: ReadonlyMap<string, unknown>, cut: boolean): Set<string> => new Set(cut ? [] : generated.keys());

function mergeNamespaces(current: NamespaceInput[] | undefined, generated: NamespaceInput[] | undefined, classIds: Set<string>): NamespaceInput[] | undefined {
  if (!current) return generated;
  const home = new Map((generated ?? []).flatMap((ns) => ns.classes.map((id) => [id, ns.id] as const)));
  const genById = new Map((generated ?? []).map((ns) => [ns.id, ns]));
  const kept = current.map((ns) => {
    const own = ns.classes.filter((id) => classIds.has(id) && (home.get(id) ?? ns.id) === ns.id);
    const added = (genById.get(ns.id)?.classes ?? []).filter((id) => !own.includes(id));
    return { ...ns, classes: [...own, ...added] };
  });
  const known = new Set(current.map((ns) => ns.id));
  return [...kept, ...(generated ?? []).filter((ns) => !known.has(ns.id))];
}

/** What the code says and, after a reading that was cut short, what `current` had and the reading did not find. */
const members = <T>(current: readonly T[] | undefined, generated: readonly T[] | undefined, cut: boolean, id: (item: T) => string): T[] => {
  const found = new Set((generated ?? []).map(id));
  return [...(generated ?? []), ...(cut ? (current ?? []).filter((item) => !found.has(id(item))) : [])];
};
const itself = (text: string): string => text;

/** Classes are matched by id: members and kind come from the code, everything else stays as it was. */
export function mergeClasses(current: ClassInput, generated: ClassInput, cut = false): ClassInput {
  const genById = new Map(generated.classes.map((c) => [c.id, c]));
  const curIds = new Set(current.classes.map((c) => c.id));
  const classes = [
    ...current.classes.map((c) => {
      const g = genById.get(c.id);
      if (!g) return cut ? c : markItem(c);
      const stereotype = g.stereotype ?? c.stereotype;
      return unmarkItem({ ...c, ...(stereotype !== undefined && { stereotype }), attributes: members(c.attributes, g.attributes, cut, itself), methods: members(c.methods, g.methods, cut, itself) });
    }),
    ...generated.classes.filter((c) => !curIds.has(c.id)),
  ];
  const relations = mergeRelations(current.relations ?? [], generated.relations ?? [], alive(genById, cut), false);
  const namespaces = mergeNamespaces(current.namespaces, generated.namespaces, new Set(classes.map((c) => c.id)));
  return { ...current, classes, relations, ...(namespaces && { namespaces }) };
}

/** The only label shape the ER generator writes: the keys between two entities, two or more, comma-separated. */
const KEY_LIST = /^[A-Za-z_$][\w$]*(?:, [A-Za-z_$][\w$]*)+$/;

/** A key list follows the code (renamed or removed keys go away); a label written by hand stays. */
function erLabel(cur: string | undefined, gen: string | undefined): string | undefined {
  return cur === undefined || KEY_LIST.test(cur) ? gen : cur;
}

/** Entities are matched by id: columns come from the code, and so do the ends and key of a relation; everything else stays. */
export function mergeEr(current: ErInput, generated: ErInput, cut = false): ErInput {
  const genById = new Map(generated.entities.map((e) => [e.id, e]));
  const curIds = new Set(current.entities.map((e) => e.id));
  const entities = [
    ...current.entities.map((e) => {
      const g = genById.get(e.id);
      if (!g) return cut ? e : markItem(e);
      return unmarkItem({ ...e, columns: members(e.columns, g.columns, cut, (column) => column.name) });
    }),
    ...generated.entities.filter((e) => !curIds.has(e.id)),
  ];
  const key = (r: Relation): string =>
    `${r.from}\u0000${r.to}\u0000${(r.fromColumns ?? []).join('\u0000')}\u0000${(r.toColumns ?? []).join('\u0000')}`;
  const relations = mergeRelations(
    current.relations ?? [],
    generated.relations ?? [],
    alive(genById, cut),
    true,
    (cur, gen) => {
      const kept = { ...cur, fromCard: gen.fromCard, toCard: gen.toCard };
      delete kept.identifying;
      delete kept.label;
      delete kept.fromColumns;
      delete kept.toColumns;
      const label = erLabel(cur.label, gen.label);
      return {
        ...kept,
        ...(gen.fromColumns !== undefined && { fromColumns: gen.fromColumns }),
        ...(gen.toColumns !== undefined && { toColumns: gen.toColumns }),
        ...(label !== undefined && { label }),
        ...(gen.identifying === true && { identifying: true }),
      };
    },
    key,
  );
  return { ...current, entities, relations };
}
