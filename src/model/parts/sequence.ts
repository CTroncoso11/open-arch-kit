import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { listAt, moveTo, objectAt, produce, splitPath } from 'oak-format/engine/model/path.js';
import { duplicateAfter, eachObject, idProblem, insertNear, objects, removeGuarded, str, strings, takenBeside } from 'oak-format/engine/model/parts/common.js';
import type { PartDescriptor, PartEdit, PartPaletteEntry, PartThumb } from 'oak-format/engine/model/parts/types.js';

const PARTICIPANT = /^participants\.\d+$/;
const NESTED = String.raw`(?:\.(?:steps|else\.\d+\.steps)\.\d+)*`;
const STEP = new RegExp(String.raw`^steps\.\d+${NESTED}$`);
const BRANCH = new RegExp(String.raw`^steps\.\d+${NESTED}\.else\.\d+$`);
const REF_KEYS: readonly string[] = ['from', 'to', 'over'];

type StepRole = 'message' | 'note' | 'divider' | 'block';
type ParticipantKind = 'participant' | 'actor' | 'service' | 'database' | 'queue' | 'external';
type BlockKind = 'loop' | 'alt' | 'opt' | 'par' | 'critical' | 'break';

const PARTICIPANT_KINDS: readonly ParticipantKind[] = ['participant', 'actor', 'service', 'database', 'queue', 'external'];
const BLOCK_ORDER: readonly BlockKind[] = ['loop', 'alt', 'opt', 'par', 'critical', 'break'];

function participantName(kind: ParticipantKind): string {
  const { names: n, content: s, sequence: t } = modelTexts();
  const names: Record<ParticipantKind, string> = { participant: t.participant, actor: n.actor, service: s.service, database: n.database, queue: t.queue, external: t.external };
  return names[kind];
}

export const isParticipantPath = (path: string): boolean => PARTICIPANT.test(path);

const isBlockKind = (k: string): k is BlockKind => BLOCK_ORDER.some((kind) => kind === k);

function palette(): readonly PartPaletteEntry[] {
  const { names: n, sequence: t } = modelTexts();
  return [
    ...PARTICIPANT_KINDS.map((kind): PartPaletteEntry => {
      const thumb: PartThumb = `seq-${kind}`;
      return { key: kind, label: participantName(kind), thumb, group: t.groups.participants };
    }),
    { key: 'message', label: t.message, thumb: 'seq-message', group: t.groups.steps },
    { key: 'note', label: n.note, thumb: 'seq-note', group: t.groups.steps },
    { key: 'divider', label: t.divider, thumb: 'seq-divider', group: t.groups.steps },
    ...BLOCK_ORDER.map((kind): PartPaletteEntry => ({ key: `block-${kind}`, label: t.blocks[kind].label, thumb: 'seq-block', group: t.groups.blocks })),
  ];
}

function stepRole(o: JsonObject): StepRole | undefined {
  if ('from' in o) return 'message';
  if ('note' in o) return 'note';
  if ('block' in o) return 'block';
  return 'divider' in o ? 'divider' : undefined;
}

function role(doc: JsonObject, path: string): string | undefined {
  if (path === '') return 'root';
  const o = objectAt(doc, path);
  if (!o) return undefined;
  if (PARTICIPANT.test(path)) return 'participant';
  if (STEP.test(path)) return stepRole(o);
  return BRANCH.test(path) ? 'branch' : undefined;
}

const participantIds = (doc: JsonObject): string[] => objects(doc.participants).map((p) => str(p.id));

const pickedIds = (doc: JsonObject, selected: readonly string[]): string[] =>
  selected.filter((p) => PARTICIPANT.test(p)).flatMap((p) => str(objectAt(doc, p)?.id) || []);

/** Ends of a new message: the two selected participants, the selected one and its neighbour, or the first two. */
function ends(doc: JsonObject, selected: readonly string[]): [string, string] | undefined {
  const all = participantIds(doc);
  const [a, b] = pickedIds(doc, selected);
  if (a !== undefined && b !== undefined) return [a, b];
  if (a !== undefined) {
    const i = all.indexOf(a);
    return [a, all[i + 1] ?? all[i - 1] ?? a];
  }
  const first = all[0];
  return first === undefined ? undefined : [first, all[1] ?? first];
}

/** Where a new step goes: right after the selected step, at the end of a selected block or branch, else at the end. */
function stepSpot(doc: JsonObject, selected: readonly string[]): { list: string; after?: string } {
  for (const p of selected) {
    const r = role(doc, p);
    if (r === 'block' || r === 'branch') return { list: `${p}.steps` };
    const at = r === 'message' || r === 'note' || r === 'divider' ? splitPath(p) : undefined;
    if (at) return { list: at.list, after: p };
  }
  return { list: 'steps' };
}

const message = (from: string, to: string): JsonObject => ({ from, to, label: modelTexts().sequence.newMessage });

function newStep(doc: JsonObject, key: string, selected: readonly string[]): Json | undefined {
  if (key === 'divider') return { divider: modelTexts().sequence.newDivider };
  if (key === 'note') {
    const over = pickedIds(doc, selected).slice(0, 2);
    const first = participantIds(doc)[0];
    const note = modelTexts().names.note;
    return over.length > 0 ? { note, over } : first === undefined ? undefined : { note, over: [first] };
  }
  const e = ends(doc, selected);
  if (!e) return undefined;
  if (key === 'message') return message(...e);
  const kind = key.startsWith('block-') ? key.slice('block-'.length) : '';
  return isBlockKind(kind) ? { block: kind, label: modelTexts().sequence.blocks[kind].guard, steps: [message(...e)] } : undefined;
}

function addParticipant(doc: JsonObject, kind: ParticipantKind, label: string, selected: readonly string[]): PartEdit | undefined {
  const id = takeId(label, takenBeside(doc, participantIds(doc)));
  const value: JsonObject = kind === 'participant' ? { id, label } : { id, label, kind };
  return insertNear(doc, 'participants', selected.find((p) => PARTICIPANT.test(p)), value);
}

function add(doc: JsonObject, key: string, selected: readonly string[]): PartEdit | undefined {
  const kind = PARTICIPANT_KINDS.find((k) => k === key);
  if (kind) return addParticipant(doc, kind, participantName(kind), selected);
  const step = newStep(doc, key, selected);
  if (step === undefined) return undefined;
  const spot = stepSpot(doc, selected);
  return insertNear(doc, spot.list, spot.after, step);
}

/** Drops messages that use a removed participant and removes it from notes (notes left without one go too). */
function prune(list: Json[], gone: ReadonlySet<string>): void {
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (!isObject(s)) continue;
    if (gone.has(str(s.from)) || gone.has(str(s.to))) {
      list.splice(i, 1);
      continue;
    }
    if (Array.isArray(s.over)) {
      const over = strings(s.over).filter((id) => !gone.has(id));
      if (over.length === 0) {
        list.splice(i, 1);
        continue;
      }
      s.over = over;
    }
    if (Array.isArray(s.steps)) prune(s.steps, gone);
    for (const e of objects(s.else)) if (Array.isArray(e.steps)) prune(e.steps, gone);
  }
}

const selectable = (doc: JsonObject, paths: readonly string[]): string[] => paths.filter((p) => p !== '' && role(doc, p) !== undefined);

function remove(doc: JsonObject, paths: readonly string[]): JsonObject {
  const valid = selectable(doc, paths);
  const gone = new Set(valid.filter((p) => PARTICIPANT.test(p)).flatMap((p) => str(objectAt(doc, p)?.id) || []));
  const next = removeGuarded(doc, valid, ['participants']);
  if (next === doc || gone.size === 0) return next;
  return produce(next, (d) => {
    const steps = listAt(d, 'steps');
    if (steps) prune(steps, gone);
  });
}

function rename(doc: JsonObject, path: string, key: string, next: string): JsonObject | string {
  const p = PARTICIPANT.test(path) ? objectAt(doc, path) : undefined;
  if (!p || key !== 'id') return doc;
  const current = str(p.id);
  const problem = idProblem(next, current, participantIds(doc));
  if (problem) return problem;
  if (next === current) return doc;
  return produce(doc, (d) => {
    const target = objectAt(d, path);
    if (target) target.id = next;
    const steps = listAt(d, 'steps');
    if (!steps) return;
    eachObject(steps, (o) => {
      if (o.from === current) o.from = next;
      if (o.to === current) o.to = next;
      if (Array.isArray(o.over)) o.over = o.over.map((x) => (x === current ? next : x));
    });
  });
}

/** Moves a participant column to `slot` (an index of the list before the move). */
export function reorderParticipant(doc: JsonObject, path: string, slot: number): PartEdit | undefined {
  if (!PARTICIPANT.test(path)) return undefined;
  const r = moveTo(doc, path, 'participants', slot);
  return r && { doc: r.doc, paths: [r.path] };
}

/** Appends an empty «else» section to the block at `path` and selects it. */
export function addBranch(doc: JsonObject, path: string): PartEdit | undefined {
  return role(doc, path) === 'block' ? insertNear(doc, `${path}.else`, undefined, { label: modelTexts().sequence.elseLabel, steps: [] }) : undefined;
}

function name(doc: JsonObject, path: string): string {
  const o = objectAt(doc, path);
  switch (role(doc, path)) {
    case 'root':
      return str(doc.title);
    case 'participant':
      return str(o?.label) || str(o?.id);
    case 'message':
      return `${str(o?.from)} → ${str(o?.to)}`;
    case 'note':
      return str(o?.note);
    case 'divider':
      return str(o?.divider);
    case 'block':
      return [str(o?.block), str(o?.label) && `[${str(o?.label)}]`].filter(Boolean).join(' ');
    case 'branch':
      return str(o?.label) || modelTexts().sequence.elseLabel;
    default:
      return '';
  }
}

export const sequence: PartDescriptor = {
  kind: 'sequence',
  role,
  name,
  get palette() {
    return palette();
  },
  add,
  remove,
  duplicate: (doc, paths) =>
    duplicateAfter(doc, selectable(doc, paths), (copy, d) => {
      if (typeof copy.id !== 'string') return;
      copy.id = takeId(copy.id, takenBeside(d, participantIds(d)));
      if (typeof copy.label === 'string') copy.label = modelTexts().parts.copy(copy.label);
    }),
  rename,
  refs: (doc, _path, key) => (REF_KEYS.includes(key) ? participantIds(doc) : []),
};
