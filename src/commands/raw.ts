import { z } from 'zod';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { NOTE_SUFFIX } from 'oak-format/engine/model/kinds.js';
import { toJson } from '../json-value.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, edited, POSITIONED, refuse } from './types.js';
import { commandsTexts } from '../i18n/commands.js';
import { UNSAFE_KEYS } from '../unsafe-keys.js';

export { toJson };

/* Low-level JSON edits of the whole file (`canvas_edit` ops): ids are searched anywhere, paths start at the file root. */

const ElementRef = z.string().min(1);

const SetShape = {
  id: ElementRef.describe('Id del elemento, ruta JSON como "edges.2", o "." para la raíz (title, direction...).'),
  fields: z.record(z.string(), z.unknown()).describe('Campos a mezclar; null borra el campo.'),
};
const AddShape = {
  to: z.string().min(1).describe('Ruta JSON de un arreglo: "nodes", "edges", "zones.0.nodes", "steps"...'),
  item: z.unknown().describe('Elemento a insertar (objeto JSON).'),
  index: z.number().int().min(0).optional().describe('Posición (default: al final).'),
};
const DeleteShape = {
  ids: z.array(ElementRef).min(1).describe('Ids (o rutas como "edges.2"). También borra las conexiones y posiciones que los usan.'),
};
const MoveShape = { id: ElementRef, x: z.number(), y: z.number() };

export const RawOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), ...SetShape }),
  z.object({ op: z.literal('add'), ...AddShape }),
  z.object({ op: z.literal('delete'), ...DeleteShape }),
  z.object({ op: z.literal('move'), ...MoveShape }),
  z.object({ op: z.literal('replace'), text: z.string().describe('Fuente completa nueva, en el formato del archivo (.json o .oak).') }),
]);
export type RawOp = z.infer<typeof RawOpSchema>;
/** The ops applied to the parsed JSON; `replace` swaps the whole text and is handled by the caller. */
export type DataOp = Exclude<RawOp, { op: 'replace' }>;

export const POSITIONED_TYPES: ReadonlySet<string> = new Set(POSITIONED);
const ID_LIST_KEYS = new Set(['nodes', 'classes']);
const REFERENCE_KEYS = ['from', 'to'] as const;
const SUMMARY_MAX = 160;

function safeKey(key: string): string {
  if (UNSAFE_KEYS.has(key)) throw new Error(commandsTexts().raw.unsafeKey(key));
  return key;
}

function children(value: Json): Json[] {
  if (Array.isArray(value)) return value;
  if (isObject(value)) return Object.entries(value).flatMap(([k, v]) => (k === 'positions' ? [] : [v]));
  return [];
}

function findById(value: Json, id: string): JsonObject | undefined {
  if (isObject(value) && value.id === id) return value;
  for (const child of children(value)) {
    const found = findById(child, id);
    if (found) return found;
  }
  return undefined;
}

function segments(path: string): string[] {
  return path.split('.').filter((s) => s.length > 0);
}

function step(value: Json | undefined, key: string): Json | undefined {
  if (Array.isArray(value)) return /^\d+$/.test(key) ? value[Number(key)] : undefined;
  return isObject(value) && !UNSAFE_KEYS.has(key) && Object.hasOwn(value, key) ? value[key] : undefined;
}

export function atPath(root: Json, path: string): Json | undefined {
  return segments(path).reduce<Json | undefined>(step, root);
}

/** The element an op names: by id anywhere in the spec, else by JSON path (edges.2), "." for the root. */
export function findElement(root: Json, ref: string): JsonObject | undefined {
  if (ref === '.') return isObject(root) ? root : undefined;
  const byId = findById(root, ref);
  if (byId) return byId;
  const byPath = atPath(root, ref);
  return isObject(byPath) ? byPath : undefined;
}

function element(root: Json, ref: string): JsonObject {
  const found = findElement(root, ref);
  if (!found) throw new Error(commandsTexts().common.noElement(ref));
  return found;
}

function arrayAt(root: Json, path: string): Json[] {
  const parts = segments(path);
  const last = parts.pop();
  if (last === undefined) throw new Error(commandsTexts().raw.missingArrayPath);
  const parent = parts.reduce<Json | undefined>(step, root);
  const existing = step(parent, last);
  if (Array.isArray(existing)) return existing;
  if (existing === undefined && isObject(parent)) {
    const created: Json[] = [];
    parent[safeKey(last)] = created;
    return created;
  }
  throw new Error(commandsTexts().raw.notArray(path));
}

const touchedRef = (target: JsonObject, ref: string): string[] => (typeof target.id === 'string' ? [target.id] : ref === '.' ? [] : [ref]);

function applySet(root: Json, ref: string, fields: Record<string, unknown>): string[] {
  const target = element(root, ref);
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) delete target[safeKey(key)];
    else target[safeKey(key)] = toJson(value);
  }
  return touchedRef(target, ref);
}

function applyAdd(root: Json, to: string, item: unknown, index: number | undefined): string[] {
  if (item === undefined) throw new Error(commandsTexts().raw.missingItem);
  const list = arrayAt(root, to);
  const at = Math.min(index ?? list.length, list.length);
  const added = toJson(item);
  list.splice(at, 0, added);
  return isObject(added) && typeof added.id === 'string' ? [added.id] : [`${to}.${at}`];
}

function references(item: Json, ids: ReadonlySet<string>): boolean {
  return (
    isObject(item) &&
    REFERENCE_KEYS.some((k) => {
      const ref = item[k];
      return typeof ref === 'string' && ids.has(ref);
    })
  );
}

function prune(value: Json, targets: ReadonlySet<JsonObject>, ids: ReadonlySet<string>, key = ''): void {
  if (Array.isArray(value)) {
    const keep = value.filter((item) => {
      if (isObject(item) && targets.has(item)) return false;
      if (typeof item === 'string' && ID_LIST_KEYS.has(key)) return !ids.has(item);
      return !references(item, ids);
    });
    value.splice(0, value.length, ...keep);
    for (const item of value) prune(item, targets, ids);
    return;
  }
  if (!isObject(value)) return;
  for (const [k, v] of Object.entries(value)) {
    if (k === 'positions' && isObject(v)) {
      for (const id of ids) delete v[id];
    } else prune(v, targets, ids, k);
  }
}

function applyDelete(root: Json, refs: readonly string[]): string[] {
  const found = refs.map((ref) => ({ ref, target: element(root, ref) }));
  const targets = new Set(found.map((f) => f.target));
  if (isObject(root) && targets.has(root)) throw new Error(commandsTexts().common.deleteRoot);
  const ids = new Set([...targets].flatMap((t) => (typeof t.id === 'string' ? [t.id] : [])));
  prune(root, targets, ids);
  return found.flatMap((f) => touchedRef(f.target, f.ref));
}

/** Whether `id` is the note of a state, which has a box of its own. Not `attachedOwner` of the engine: it loads what draws, and the cloud server runs this. */
function isNoteOfState(root: JsonObject, id: string): boolean {
  if (root.type !== 'state' || !id.endsWith(NOTE_SUFFIX)) return false;
  const note = findById(root, id.slice(0, -NOTE_SUFFIX.length))?.note;
  return typeof note === 'string' && note !== '';
}

/** Writes a rounded position; an existing `locked` flag stays. */
function applyMove(root: Json, id: string, x: number, y: number): string[] {
  if (!isObject(root) || typeof root.type !== 'string' || !POSITIONED_TYPES.has(root.type)) {
    throw new Error(commandsTexts().raw.noPositions([...POSITIONED_TYPES].join(', ')));
  }
  if (!findById(root, id) && !isNoteOfState(root, id)) throw new Error(commandsTexts().common.noElement(id));
  const positions = isObject(root.positions) ? root.positions : {};
  const old = positions[safeKey(id)];
  const next: JsonObject = { x: Math.round(x), y: Math.round(y) };
  if (isObject(old) && typeof old.locked === 'boolean') next.locked = old.locked;
  positions[id] = next;
  root.positions = positions;
  return [id];
}

function describeOp(op: RawOp): string {
  switch (op.op) {
    case 'set':
      return `${op.id}: ${Object.keys(op.fields).join(', ') || commandsTexts().raw.noFields}`;
    case 'add': {
      const id = isObject(op.item) && typeof op.item.id === 'string' ? `${op.item.id} ` : '';
      return commandsTexts().raw.addedTo(id, op.to);
    }
    case 'delete':
      return commandsTexts().common.removed(op.ids.join(', '));
    case 'move':
      return commandsTexts().common.movedTo(op.id, `${Math.round(op.x)},${Math.round(op.y)}`);
    case 'replace':
      return commandsTexts().raw.replacedText;
  }
}

/** What several ops say, on one short line. */
export function joinSummaries(summaries: readonly string[]): string {
  const text = summaries.join('; ');
  return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1)}…` : text;
}

export const summarizeRawOps = (ops: readonly RawOp[]): string => joinSummaries(ops.map(describeOp));

/** Applies one data op to `root` in place and returns the ids (or JSON paths) it changed; throws an error when it cannot. */
export function applyRawOp(root: Json, op: DataOp): string[] {
  if (op.op === 'set') return applySet(root, op.id, op.fields);
  if (op.op === 'add') return applyAdd(root, op.to, op.item, op.index);
  if (op.op === 'delete') return applyDelete(root, op.ids);
  return applyMove(root, op.id, op.x, op.y);
}

/** A copy of `doc` without the elements `refs` name and what references them (edges, id lists, positions). */
export function deleteRaw(doc: JsonObject, refs: readonly string[]): JsonObject {
  const next = structuredClone(doc);
  applyDelete(next, refs);
  return next;
}

const rawCommand = <S extends z.ZodRawShape>(op: DataOp['op'], title: string, description: string, shape: S) =>
  defineCommand({
    name: `raw_${op}`,
    title,
    description,
    args: z.object(shape),
    scope: 'file',
    run(doc, args, { unreadable }) {
      const parsed = RawOpSchema.safeParse({ ...args, op });
      if (!parsed.success || parsed.data.op === 'replace') return refuse(`raw_${op}: ${commandsTexts().raw.badArgs}`);
      const data = parsed.data;
      const next = structuredClone(doc);
      try {
        const touched = applyRawOp(next, data);
        const wrong = unreadable?.(next);
        if (wrong !== undefined && unreadable?.(doc) === undefined) return refuse(`raw_${op}: ${wrong}`);
        return edited(doc, next, touched, describeOp(data));
      } catch (err) {
        return refuse(err instanceof Error ? err.message : String(err));
      }
    },
  });

const rawSetCommand = rawCommand('set', 'Mezclar campos', 'Mezcla campos en un elemento (id, ruta JSON del archivo o "." para la raíz); null borra el campo.', SetShape);
const rawAddCommand = rawCommand('add', 'Insertar en un arreglo', 'Inserta un elemento en el arreglo de una ruta JSON del archivo (se crea si falta), al final o en index.', AddShape);
const rawDeleteCommand = rawCommand('delete', 'Borrar por id o ruta', 'Borra elementos por id o ruta JSON, con las conexiones, listas de ids y posiciones que los usan.', DeleteShape);
const rawMoveCommand = rawCommand('move', 'Fijar posición', 'Fija la posición de un nodo (flow, architecture, er, class, state) en la raíz del archivo; conserva el bloqueo.', MoveShape);

const replaceCommand = defineCommand({
  name: 'replace',
  title: 'Reemplazar documento',
  description: 'Reemplaza el documento completo (por ejemplo para restaurar una versión). Un solo paso deshacible.',
  args: z.object({ doc: JsonObjectSchema.describe('Documento nuevo completo (JSON).') }),
  scope: 'file',
  replaces: true,
  run(doc, args) {
    return edited(doc, structuredClone(args.doc), [], commandsTexts().raw.replacedDocument);
  },
});

export const RAW_COMMANDS = [rawSetCommand, rawAddCommand, rawDeleteCommand, rawMoveCommand, replaceCommand];
