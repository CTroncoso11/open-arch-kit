import type { MessageKind, ParticipantKind, SeqBlockKind } from 'oak-format/engine/types.js';
import { IdPool, type Losses, pick, type SequenceInput, unquote } from '../shared.js';
import { baseFields, decodeText, type MermaidSource, oneLine, statementsOf } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

export type StepInput = SequenceInput['steps'][number];
type ParticipantInput = SequenceInput['participants'][number];

interface MessageIn {
  from: string;
  to: string;
  label?: string;
  kind?: MessageKind;
  activate?: boolean;
  deactivate?: boolean;
}

interface BlockIn {
  block: SeqBlockKind;
  label?: string;
  steps: StepInput[];
  else: { label?: string; steps: StepInput[] }[];
}

interface Frame {
  kind: 'block' | 'box' | 'rect';
  block?: BlockIn;
  steps: StepInput[];
}

const ARROWS: [token: string, kind: MessageKind, loss?: 'bidirectional' | 'crossed'][] = [
  ['<<-->>', 'reply', 'bidirectional'],
  ['<<->>', 'sync', 'bidirectional'],
  ['-->>', 'reply'],
  ['->>', 'sync'],
  ['--x', 'reply', 'crossed'],
  ['-x', 'sync', 'crossed'],
  ['--)', 'async'],
  ['-)', 'async'],
  ['-->', 'reply'],
  ['->', 'sync'],
];

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ARROW = new RegExp(ARROWS.map(([t]) => escapeRe(t)).join('|'), 'g');

interface MessageParts {
  from: string;
  arrow: string;
  sign: string;
  to: string;
  text: string;
}

/** `A->>+B: text`, cut at its first arrow and at the first colon after the name. */
function messageOf(line: string): MessageParts | undefined {
  ARROW.lastIndex = 1;
  const found = ARROW.exec(line);
  const rest = found ? line.slice(ARROW.lastIndex).trimStart() : '';
  if (!found || rest === '') return undefined;
  const sign = rest.length > 1 && /^[+-]/.test(rest) ? rest.charAt(0) : '';
  const target = rest.slice(sign.length).trimStart();
  const colon = target.indexOf(':', 1);
  const [to, text] = colon === -1 ? [target, ''] : [target.slice(0, colon), target.slice(colon + 1)];
  return { from: line.slice(0, found.index).trimEnd(), arrow: found[0], sign, to: to.trimEnd(), text };
}

const BLOCKS: Record<string, SeqBlockKind> = { loop: 'loop', alt: 'alt', opt: 'opt', par: 'par', critical: 'critical', break: 'break' };
const ELSE_WORDS: Record<string, SeqBlockKind> = { else: 'alt', and: 'par', option: 'critical' };

/** `create participant DB@{ "type": "database" } as Orders`, where only the keyword and the name are needed. */
const DECLARATION = /^(create\s+)?(participant|actor)\s+(.+)$/i;
/** The end of the data, when only an alias comes after it. */
const DATA_END = /\}\s*?(?:$|\sas\s+)/gi;
const DATA_TYPE = /\btype["']?\s*:\s*["']?([\w-]+)/;
/** The types of participant that Oak can draw; `participant` itself is what remains for all the others. */
const KIND_OF_TYPE: Record<string, ParticipantKind> = {
  actor: 'actor',
  boundary: 'external',
  database: 'database',
  collections: 'database',
  queue: 'queue',
};

/** What a declaration says after its keyword. */
function declared(text: string): { name: string; data: string; alias: string } {
  const as = /(?<=.)\sas\s+/i.exec(text);
  const from = text.indexOf('@{', 1);
  DATA_END.lastIndex = from + 2;
  const end = from === -1 || (as && as.index < from) ? null : DATA_END.exec(text);
  if (end) return { name: text.slice(0, from), data: text.slice(from + 2, end.index), alias: text.slice(end.index + end[0].length) };
  return as ? { name: text.slice(0, as.index), data: '', alias: text.slice(as.index + as[0].length) } : { name: text, data: '', alias: '' };
}

const STATEMENT = /^(?:(?:create\s+)?(?:participant|actor)\s|destroy\s|note\s+(?:left of|right of|over)\s|(?:de)?activate\s|(?:loop|alt|opt|par|critical|break|rect|box)\s|(?:end|autonumber)$)/i;
const isStatement = (text: string): boolean => STATEMENT.test(text) || messageOf(text) !== undefined;

export function importSequence(src: MermaidSource, losses: Losses): SequenceInput {
  const pool = new IdPool();
  const participants = new Map<string, ParticipantInput>();
  const root: Frame = { kind: 'box', steps: [] };
  const stack: Frame[] = [root];
  let autonumber = false;
  let title = src.title;
  let last: MessageIn | undefined;
  const pendingCreate = new Set<string>();
  const pendingDestroy = new Set<string>();

  const participant = (name: string, kind: ParticipantKind = 'participant', label?: string): string => {
    const raw = name.trim();
    const id = pool.id(raw, 'p');
    if (!participants.has(id)) {
      const p: ParticipantInput = { id, kind };
      const text = label ?? raw;
      if (text !== id) p.label = text;
      participants.set(id, p);
    }
    return id;
  };

  const current = (): Frame => stack.at(-1) ?? root;
  const push = (step: StepInput): void => {
    current().steps.push(step);
  };

  for (const rawLine of src.lines.flatMap(({ text }) => statementsOf(text, isStatement))) {
    const line = rawLine.trim();
    if (!line) continue;
    const lower = line.toLowerCase();

    const declaration = DECLARATION.exec(line);
    if (declaration) {
      const [, create, keyword = '', rest = ''] = declaration;
      const { name, data, alias } = declared(rest);
      const type = DATA_TYPE.exec(data)?.[1];
      const kind = pick(KIND_OF_TYPE, type ?? keyword.toLowerCase());
      if (type !== undefined && !kind) losses.add(convertTexts().sequence.participantType(type));
      const id = participant(name, kind, alias ? oneLine(decodeText(alias)) : undefined);
      if (create) pendingCreate.add(id);
      continue;
    }

    const destroy = /^destroy\s+(.+)$/i.exec(line);
    if (destroy) {
      pendingDestroy.add(participant(destroy[1] ?? ''));
      continue;
    }

    if (lower === 'autonumber' || lower.startsWith('autonumber ')) {
      autonumber = true;
      if (lower !== 'autonumber') losses.add(convertTexts().sequence.autonumber);
      continue;
    }

    const t = /^title\s*:?\s*(.+)$/i.exec(line);
    if (t) {
      title = t[1]?.trim();
      continue;
    }

    const note = /^note\s+(left of|right of|over)\s+([^:]+?)\s*:\s*(.*)$/i.exec(line);
    if (note) {
      const sideWord = note[1]?.toLowerCase();
      const side = sideWord === 'left of' ? 'left' : sideWord === 'right of' ? 'right' : 'over';
      const named = new Set((note[2] ?? '').split(',').map((p) => participant(p)));
      const inOrder = named.size > 2 ? [...participants.keys()].filter((id) => named.has(id)) : [...named];
      // A note has two ends: those in the middle are under it anyway.
      const over = [inOrder[0], inOrder.length > 1 ? inOrder.at(-1) : undefined].filter((id) => id !== undefined);
      push({ note: oneLine(decodeText(note[3] ?? '')), over, side });
      continue;
    }

    const act = /^(activate|deactivate)\s+(.+)$/i.exec(line);
    if (act) {
      const id = participant(act[2] ?? '');
      if (act[1]?.toLowerCase() === 'activate' && last?.to === id) last.activate = true;
      else if (act[1]?.toLowerCase() === 'deactivate' && last?.from === id) last.deactivate = true;
      else losses.add(convertTexts().sequence.unmatched(line));
      continue;
    }

    const word = /^(\w+)\b\s*(.*)$/.exec(line);
    const kw = word?.[1]?.toLowerCase() ?? '';
    const rest = word?.[2]?.trim() ?? '';
    const message = messageOf(line);
    const blockKind = pick(BLOCKS, kw);
    if (blockKind && !message) {
      const block: BlockIn = { block: blockKind, steps: [], else: [] };
      if (rest) block.label = oneLine(decodeText(rest));
      push(block);
      stack.push({ kind: 'block', block, steps: block.steps });
      continue;
    }
    const elseOf = pick(ELSE_WORDS, kw);
    if (elseOf && !message) {
      const frame = current();
      if (frame.kind !== 'block' || !frame.block) {
        losses.add(convertTexts().sequence.outsideBlock(line));
        continue;
      }
      if (frame.block.block !== elseOf) losses.add(convertTexts().sequence.otherBranch(kw, frame.block.block));
      const branch: { label?: string; steps: StepInput[] } = { steps: [] };
      if (rest) branch.label = oneLine(decodeText(rest));
      frame.block.else.push(branch);
      frame.steps = branch.steps;
      continue;
    }
    if (kw === 'rect' || kw === 'box') {
      losses.add(kw === 'rect' ? convertTexts().sequence.backgrounds : convertTexts().sequence.boxes);
      stack.push({ kind: kw, steps: current().steps });
      continue;
    }
    if (kw === 'end' && rest === '') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (kw === 'link' || kw === 'links' || kw === 'properties' || kw === 'details') {
      losses.add(convertTexts().sequence.links);
      continue;
    }

    if (message) {
      const arrow = ARROWS.find(([tok]) => tok === message.arrow);
      const from = participant(message.from);
      const to = participant(message.to);
      const msg: MessageIn = { from, to };
      let kind: MessageKind = arrow?.[1] ?? 'sync';
      if (arrow?.[2]) losses.add(convertTexts().sequence[arrow[2]]);
      if (pendingCreate.has(to)) {
        kind = 'create';
        pendingCreate.delete(to);
      } else if (pendingDestroy.has(to) || pendingDestroy.has(from)) {
        kind = 'destroy';
        pendingDestroy.delete(pendingDestroy.has(to) ? to : from);
      }
      if (kind !== 'sync') msg.kind = kind;
      const label = oneLine(decodeText(message.text));
      if (label) msg.label = label;
      if (message.sign === '+') msg.activate = true;
      if (message.sign === '-') msg.deactivate = true;
      push(msg);
      last = msg;
      continue;
    }
    losses.skipped(line);
  }

  if (participants.size === 0) throw new Error(convertTexts().sequence.noParticipants);
  const spec: SequenceInput = {
    type: 'sequence',
    ...baseFields(src),
    participants: [...participants.values()],
    steps: root.steps,
  };
  if (title) spec.title = unquote(title);
  if (autonumber) spec.autonumber = true;
  return spec;
}
