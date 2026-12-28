import type { Direction, StateKind } from 'oak-format/engine/types.js';
import { IdPool, type Losses, pick, type StateInput } from '../shared.js';
import { CLASS_REF, MermaidStyles } from './class-defs.js';
import { baseFields, decodeText, directionOf, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type StateNodeInput = StateInput['states'][number];
type TransitionInput = NonNullable<StateInput['transitions']>[number];

interface Node {
  id: string;
  /** Its name in Mermaid; a start and an end have none. */
  raw?: string;
  label?: string;
  kind: StateKind;
  entry?: string;
  exit?: string;
  do?: string;
  notes: string[];
  children: Node[];
}

const STEREOTYPES: Record<string, StateKind> = { choice: 'choice', fork: 'fork', join: 'join' };
const PSEUDO = '[*]';
const TRANSITION = new RegExp(String.raw`^(\S{1,${NAME_MAX}})\s*-->\s*(\S{1,${NAME_MAX}}?)\s*(?::\s*(.*))?$`);
const STYLED = new RegExp(String.raw`(?<![^\s:])([^\s:]+)${CLASS_REF}`, 'g');

export function importState(src: MermaidSource, losses: Losses): StateInput {
  const pool = new IdPool();
  const byRaw = new Map<string, Node>();
  const root: Node = { id: '', kind: 'state', notes: [], children: [] };
  const stack: Node[] = [root];
  const pseudo = new Map<string, Node>();
  const transitions: TransitionInput[] = [];
  let direction: Direction | undefined;
  const styles = new MermaidStyles(losses);

  const scope = (): Node => stack.at(-1) ?? root;

  /** Takes the `:::name` out of a line; what follows a colon is text. */
  const withoutClasses = (line: string): string => {
    const colon = line.search(/(?<!:):(?!:)/);
    const head = colon === -1 ? line : line.slice(0, colon);
    const plain = head.replace(STYLED, (_whole, raw: string, name: string) => {
      styles.use(raw, name);
      return raw;
    });
    return plain + line.slice(head.length);
  };

  const state = (raw: string): Node => {
    let n = byRaw.get(raw);
    if (!n) {
      n = { id: pool.id(raw, 's'), raw, kind: 'state', notes: [], children: [] };
      if (n.id !== raw) n.label = raw;
      byRaw.set(raw, n);
      scope().children.push(n);
    }
    return n;
  };

  const terminal = (role: 'start' | 'end'): Node => {
    const s = scope();
    const key = `${s.id}|${role}`;
    let n = pseudo.get(key);
    if (!n) {
      n = { id: pool.fresh(s.id ? `${s.id}_${role}` : role), kind: role, notes: [], children: [] };
      pseudo.set(key, n);
      if (role === 'start') s.children.unshift(n);
      else s.children.push(n);
    }
    return n;
  };

  const describe = (n: Node, text: string): void => {
    const action = /^(entry|exit|do)\s*\/\s*(.*)$/i.exec(text);
    const verb = action?.[1]?.toLowerCase();
    const value = action?.[2]?.trim() ?? '';
    if (verb === 'entry') n.entry = value;
    else if (verb === 'exit') n.exit = value;
    else if (verb === 'do') n.do = value;
    else if (n.label === undefined || n.label === n.id) n.label = text;
    else n.notes.push(text);
  };

  const lines = src.lines;
  for (let i = 0; i < lines.length; i++) {
    const text = (lines[i]?.text ?? '').trim();
    if (styles.read(text)) continue;
    const line = withoutClasses(text);
    if (!line) continue;

    if (line === '}') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (line === '--') {
      losses.add(convertTexts().state.regions);
      continue;
    }
    const dir = /^direction\s+(\w+)$/i.exec(line);
    if (dir) {
      if (stack.length > 1) losses.add(convertTexts().state.compositeDirection);
      else direction = directionOf(dir[1], losses);
      continue;
    }
    if (/^(hide empty description|scale\s)/i.test(line)) continue;

    const noteBlock = /^note\s+(left|right)\s+of\s+(\S+)\s*$/i.exec(line);
    if (noteBlock) {
      const body: string[] = [];
      while (i + 1 < lines.length && !/^\s*end\s+note\s*$/i.test(lines[i + 1]?.text ?? '')) {
        i++;
        body.push((lines[i]?.text ?? '').trim());
      }
      i++;
      state(noteBlock[2] ?? '').notes.push(oneLine(body.join('\n')));
      continue;
    }
    const note = /^note\s+(left|right)\s+of\s+(\S+)\s*:\s*(.*)$/i.exec(line);
    if (note) {
      state(note[2] ?? '').notes.push(oneLine(decodeText(note[3] ?? '')));
      continue;
    }
    if (/^note\s+"/i.test(line)) {
      losses.add(convertTexts().state.floatingNotes);
      continue;
    }

    const tr = TRANSITION.exec(line);
    if (tr) {
      const from = tr[1] === PSEUDO ? terminal('start') : state(tr[1] ?? '');
      const to = tr[2] === PSEUDO ? terminal('end') : state(tr[2] ?? '');
      const t: TransitionInput = { from: from.id, to: to.id };
      const label = oneLine(decodeText(tr[3] ?? ''));
      if (label) t.label = label;
      transitions.push(t);
      continue;
    }

    const alias = /^state\s+"([^"]*)"\s+as\s+(\S+?)\s*(\{)?$/.exec(line) ?? /^state\s+(\S+?)\s+as\s+"([^"]*)"\s*(\{)?$/.exec(line);
    if (alias) {
      const quotedFirst = line.startsWith('state "');
      const raw = (quotedFirst ? alias[2] : alias[1]) ?? '';
      const label = oneLine(decodeText((quotedFirst ? alias[1] : alias[2]) ?? ''));
      const n = state(raw);
      n.label = label;
      if (alias[3]) stack.push(n);
      continue;
    }
    const stereo = /^state\s+(\S+)\s+<<(\w+)>>\s*$/.exec(line);
    if (stereo) {
      const n = state(stereo[1] ?? '');
      const kind = pick(STEREOTYPES, (stereo[2] ?? '').toLowerCase());
      if (kind) n.kind = kind;
      else losses.add(convertTexts().state.stereotype(stereo[2] ?? ''));
      continue;
    }
    const composite = /^state\s+(\S+?)\s*\{$/.exec(line);
    if (composite) {
      stack.push(state(composite[1] ?? ''));
      continue;
    }
    const decl = /^state\s+(\S+?)\s*(?::\s*(.*))?$/.exec(line);
    if (decl) {
      const n = state(decl[1] ?? '');
      if (decl[2]) describe(n, oneLine(decodeText(decl[2])));
      continue;
    }
    const desc = /^([^\s:]+)\s*:\s*(.+)$/.exec(line);
    if (desc) {
      describe(state(desc[1] ?? ''), oneLine(decodeText(desc[2] ?? '')));
      continue;
    }
    if (/^[^\s{}]+$/.test(line)) {
      state(line);
      continue;
    }
    losses.skipped(line);
  }

  const out = (n: Node): StateNodeInput => {
    const s: StateNodeInput = { id: n.id };
    if (n.kind !== 'state') s.kind = n.kind;
    if (n.label !== undefined && n.label !== n.id) s.label = n.label;
    if (n.entry !== undefined) s.entry = n.entry;
    if (n.exit !== undefined) s.exit = n.exit;
    if (n.do !== undefined) s.do = n.do;
    if (n.notes.length > 0) s.note = n.notes.join(' ');
    if (n.children.length > 0) s.states = n.children.map(out);
    return n.raw === undefined ? s : { ...s, ...styles.box(n.raw) };
  };

  if (root.children.length === 0) throw new Error(convertTexts().state.noStates);
  const spec: StateInput = { type: 'state', ...baseFields(src), ...styles.definitions(), states: root.children.map(out), transitions };
  styles.report();
  if (direction) spec.direction = direction;
  return spec;
}
