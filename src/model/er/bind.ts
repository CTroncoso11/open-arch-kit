import { liveTexts, modelTexts } from 'oak-format/engine/i18n/model.js';
import { isObject, type Json, type JsonObject, type Patch } from 'oak-format/engine/model/model.js';
import { edgeAt, edgeObjects, findNode, patchEdge, patchNode } from 'oak-format/engine/model/ops.js';
import {
  DEFAULT_FROM_CARD,
  DEFAULT_TO_CARD,
  keyColumnName,
  keyColumnType,
  keyEndColumns,
  keyEntitiesOf,
  keyEntityOf,
  keyPairs,
  keyProblem,
  keyRelationOf,
  keyRole,
  matchKey,
  primaryKey,
  type KeyColumn,
  type KeyEntity,
  type KeyPair,
  type KeyRelation,
} from 'oak-format/engine/model/er/keys.js';

export type KeyRefusal = 'many-to-many' | 'no-primary-key' | 'needs-column' | 'missing';

export const KEY_REFUSAL_TEXT: Record<KeyRefusal, string> = liveTexts(() => {
  const t = modelTexts().keys;
  return { 'many-to-many': t.manyToMany, 'no-primary-key': t.noPrimaryKey, 'needs-column': t.needsColumn, missing: t.missing };
});

const sameColumns = (value: Json | undefined, expected: readonly string[]): boolean =>
  Array.isArray(value) && value.length === expected.length && value.every((name, i) => name === expected[i]);

function writeRelationKey(doc: JsonObject, index: number, fromColumns: readonly string[], toColumns: readonly string[]): JsonObject {
  const relation = edgeAt(doc, index);
  if (relation && sameColumns(relation.fromColumns, fromColumns) && sameColumns(relation.toColumns, toColumns)) return doc;
  return patchEdge(doc, index, { fromColumns: [...fromColumns], toColumns: [...toColumns] });
}

export function clearRelationKey(doc: JsonObject, index: number): JsonObject {
  const relation = edgeAt(doc, index);
  if (!relation || (relation.fromColumns === undefined && relation.toColumns === undefined)) return doc;
  return patchEdge(doc, index, { fromColumns: undefined, toColumns: undefined });
}

function takenChildColumns(doc: JsonObject, index: number, childId: string): Set<string> {
  const taken = new Set<string>();
  const relations = edgeObjects(doc);
  for (let i = 0; i < relations.length; i++) {
    if (i === index) continue;
    const other = relations[i];
    if (!other) continue;
    const parsed = keyRelationOf(other);
    const role = keyRole(parsed);
    if (!role) continue;
    const otherChildId = role.child === 'from' ? parsed.from : parsed.to;
    if (otherChildId !== childId) continue;
    const pairs = keyPairs(parsed);
    if (!pairs) continue;
    for (const pair of pairs) taken.add(pair.child);
  }
  return taken;
}

/** Binds relation `index` by the rules: reuses matching child columns, adds the missing FK columns to the child when `create`, writes fromColumns/toColumns. */
export function bindRelation(doc: JsonObject, index: number, opts: { create: boolean }): { doc: JsonObject } | { refused: KeyRefusal } {
  const relation = edgeAt(doc, index);
  if (!relation || typeof relation.from !== 'string' || typeof relation.to !== 'string') return { refused: 'missing' };
  const rel = keyRelationOf(relation);
  const role = keyRole(rel);
  if (!role) return { refused: 'many-to-many' };
  const parentId = role.parent === 'from' ? rel.from : rel.to;
  const childId = role.child === 'from' ? rel.from : rel.to;
  const parentRaw = findNode(doc, parentId);
  const childRaw = findNode(doc, childId);
  const parent = keyEntityOf(parentRaw);
  const child = keyEntityOf(childRaw);
  if (!parentRaw || !childRaw || !parent || !child) return { refused: 'missing' };
  const pk = primaryKey(parent);
  if (pk.length === 0) return { refused: 'no-primary-key' };
  const taken = takenChildColumns(doc, index, childId);
  const match = matchKey(parent, child, { identifying: rel.identifying === true, taken });
  if (match.missing.length > 0 && !opts.create) return { refused: 'needs-column' };

  const parentByName = new Map(parent.columns.map((column) => [column.name, column]));
  const matchedByParent = new Map(match.pairs.map((pair) => [pair.parent, pair.child]));
  const childRawColumns = Array.isArray(childRaw.columns) ? childRaw.columns : [];
  const takenNames = childRawColumns.flatMap((column) => (isObject(column) && typeof column.name === 'string' ? [column.name] : []));
  const parentCard = role.parent === 'from' ? (rel.fromCard ?? DEFAULT_FROM_CARD) : (rel.toCard ?? DEFAULT_TO_CARD);
  const nullable = parentCard === 'zero-one';
  const pairs: KeyPair[] = [];
  const added: JsonObject[] = [];
  for (const pkName of pk) {
    const matched = matchedByParent.get(pkName);
    if (matched !== undefined) {
      pairs.push({ parent: pkName, child: matched });
      continue;
    }
    const pkColumn = parentByName.get(pkName);
    const type = keyColumnType(pkColumn?.type);
    const name = keyColumnName(parent.id, pkName, takenNames);
    takenNames.push(name);
    added.push({
      name,
      ...(type === undefined ? {} : { type }),
      key: 'fk',
      ...(nullable ? { nullable: true } : {}),
    });
    pairs.push({ parent: pkName, child: name });
  }

  const matchedChildren = new Set(pairs.filter((pair) => matchedByParent.get(pair.parent) === pair.child).map((pair) => pair.child));
  let columnsChanged = added.length > 0;
  const columns: Json[] = childRawColumns.map((column) => {
    if (
      !isObject(column) ||
      typeof column.name !== 'string' ||
      !matchedChildren.has(column.name) ||
      (column.key !== undefined && column.key !== null)
    ) {
      return column;
    }
    columnsChanged = true;
    return { ...column, key: 'fk' };
  });
  if (added.length > 0) columns.push(...added);

  let next = doc;
  if (columnsChanged) next = patchNode(next, childId, { columns });
  const ends = keyEndColumns(role, pairs);
  next = writeRelationKey(next, index, ends.fromColumns, ends.toColumns);
  return { doc: next };
}

/** Writes an explicit key after checking that the columns exist, the counts match and no column repeats on one side. */
export function setRelationKey(
  doc: JsonObject,
  index: number,
  fromColumns: readonly string[],
  toColumns: readonly string[],
): { doc: JsonObject } | { refused: string } {
  const relation = edgeAt(doc, index);
  if (!relation || typeof relation.from !== 'string' || typeof relation.to !== 'string') return { refused: KEY_REFUSAL_TEXT.missing };
  const rel: KeyRelation = {
    ...keyRelationOf(relation),
    fromColumns: [...fromColumns],
    toColumns: [...toColumns],
  };
  const problem = keyProblem(rel, keyEntitiesOf(doc));
  if (problem !== undefined) return { refused: problem };
  return { doc: writeRelationKey(doc, index, fromColumns, toColumns) };
}

function renamedColumns(value: Json | undefined, applies: boolean, renamed: ReadonlyMap<string, string>): string[] | undefined {
  if (!applies || !Array.isArray(value)) return undefined;
  let changed = false;
  const next: string[] = [];
  for (const name of value) {
    if (typeof name !== 'string') return undefined;
    const replacement = renamed.get(name);
    if (replacement !== undefined && replacement !== name) changed = true;
    next.push(replacement ?? name);
  }
  return changed ? next : undefined;
}

/** After the columns of `entityId` changed: when the count is the same, a name that changed at the same position is a rename and every key that names it follows. */
export function renameKeyColumns(doc: JsonObject, entityId: string, before: readonly KeyColumn[], after: readonly KeyColumn[]): JsonObject {
  if (before.length !== after.length) return doc;
  const renamed = new Map<string, string>();
  for (let i = 0; i < before.length; i++) {
    const oldName = before[i]?.name;
    const newName = after[i]?.name;
    if (oldName !== undefined && newName !== undefined && oldName !== newName) renamed.set(oldName, newName);
  }
  if (renamed.size === 0) return doc;
  let next = doc;
  const count = edgeObjects(doc).length;
  for (let i = 0; i < count; i++) {
    const relation = edgeAt(next, i);
    if (!relation) continue;
    const fromColumns = renamedColumns(relation.fromColumns, relation.from === entityId, renamed);
    const toColumns = renamedColumns(relation.toColumns, relation.to === entityId, renamed);
    if (fromColumns === undefined && toColumns === undefined) continue;
    const patch: Patch = {};
    if (fromColumns !== undefined) patch.fromColumns = fromColumns;
    if (toColumns !== undefined) patch.toColumns = toColumns;
    next = patchEdge(next, i, patch);
  }
  return next;
}

const hasKeyFields = (relation: JsonObject): boolean => relation.fromColumns !== undefined || relation.toColumns !== undefined;

function staleBoundKey(relation: JsonObject, entities: ReadonlyMap<string, KeyEntity>): boolean {
  if (!hasKeyFields(relation)) return false;
  const parsed = keyRelationOf(relation);
  if (parsed.fromColumns === undefined || parsed.toColumns === undefined) return true;
  return keyProblem(parsed, entities) !== undefined;
}

function childColumnsIn(doc: JsonObject): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const count = edgeObjects(doc).length;
  for (let i = 0; i < count; i++) {
    const relation = edgeAt(doc, i);
    if (!relation) continue;
    const parsed = keyRelationOf(relation);
    const role = keyRole(parsed);
    if (!role) continue;
    const pairs = keyPairs(parsed);
    if (!pairs) continue;
    const childId = role.child === 'from' ? parsed.from : parsed.to;
    let names = out.get(childId);
    if (!names) {
      names = new Set<string>();
      out.set(childId, names);
    }
    for (const pair of pairs) names.add(pair.child);
  }
  return out;
}

function updateEntityColumns(doc: JsonObject, entityId: string, update: (columns: Json[]) => { columns: Json[]; changed: boolean }): JsonObject {
  const entity = findNode(doc, entityId);
  if (!entity) return doc;
  const raw = Array.isArray(entity.columns) ? entity.columns : [];
  const { columns, changed } = update(raw);
  return changed ? patchNode(doc, entityId, { columns }) : doc;
}

/** Invariants after any command on an ER document; returns `after` itself when nothing changes. */
export function settleErKeys(before: JsonObject, after: JsonObject): JsonObject {
  if (after.type !== 'er') return after;
  let next = after;

  const entities = keyEntitiesOf(after);
  const count = edgeObjects(after).length;
  for (let i = 0; i < count; i++) {
    const relation = edgeAt(next, i);
    if (!relation || !hasKeyFields(relation)) continue;
    if (staleBoundKey(relation, entities)) next = clearRelationKey(next, i);
  }

  const marked = childColumnsIn(next);
  for (const [entityId, names] of marked) {
    next = updateEntityColumns(next, entityId, (raw) => {
      let changed = false;
      const columns = raw.map((column) => {
        if (
          !isObject(column) ||
          typeof column.name !== 'string' ||
          !names.has(column.name) ||
          (column.key !== undefined && column.key !== null)
        ) {
          return column;
        }
        changed = true;
        return { ...column, key: 'fk' };
      });
      return { columns, changed };
    });
  }

  const beforeChildren = before.type === 'er' ? childColumnsIn(before) : new Map<string, Set<string>>();
  const afterChildren = childColumnsIn(next);
  for (const [entityId, names] of beforeChildren) {
    const stillUsed = afterChildren.get(entityId);
    const dropped = new Set([...names].filter((name) => !stillUsed?.has(name)));
    if (dropped.size === 0) continue;
    next = updateEntityColumns(next, entityId, (raw) => {
      let changed = false;
      const columns = raw.map((column) => {
        if (!isObject(column) || typeof column.name !== 'string' || !dropped.has(column.name) || column.key !== 'fk') return column;
        changed = true;
        const rest: JsonObject = { ...column };
        delete rest.key;
        return rest;
      });
      return { columns, changed };
    });
  }
  return next;
}
