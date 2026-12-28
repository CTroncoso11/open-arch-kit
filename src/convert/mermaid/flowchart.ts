import type { EdgeMarker } from 'oak-format/engine/model/kinds.js';
import type { Direction, EdgeKind, FlowNodeKind } from 'oak-format/engine/types.js';
import { assertPieces } from '../growth.js';
import { END_WORDS, type EdgeInput, type FlowInput, type FlowLaneInput, type FlowNodeInput, IdPool, type Losses, pick, redirectContainerEnds, START_WORDS, toId } from '../shared.js';
import { CLASS_REF, MermaidStyles, type Look } from './class-defs.js';
import { baseFields, decodeText, directionOf, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type Shape = 'plain' | 'action' | 'decision' | 'stadium' | 'circle' | 'end' | 'start' | 'fork' | 'note';
/** Shapes with no counterpart whose name is said in the losses. */
type OddName = 'subroutine' | 'cylinder' | 'slanted' | 'hexagon';

interface RawNode {
  raw: string;
  shape: Shape;
  label?: string;
  explicit: boolean;
}

interface RawEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
  /** Its place among all the links of the text, which also counts the invisible ones. */
  index: number;
  /** What its arrow draws beside its kind. */
  look: Look;
  /** Its own name, `e1@-->`. */
  name: string | undefined;
}

interface Subgraph {
  raw: string;
  title: string;
  parent?: string;
  nodes: string[];
}

interface Link {
  kind: EdgeKind;
  label?: string;
  reverse: boolean;
  invisible: boolean;
  look: Look;
}

const ID = /[A-Za-z0-9_\u00C0-\uFFFF](?:[A-Za-z0-9_\u00C0-\uFFFF]|[.-](?=[A-Za-z0-9_\u00C0-\uFFFF]))*/y;

const BAR = /\|/g;
const BRACKETS: [open: string, close: RegExp, shape: Shape, name?: OddName][] = [
  ['(((', /\)\)\)/g, 'end'],
  ['((', /\)\)/g, 'circle'],
  ['([', /\]\)/g, 'stadium'],
  ['[[', /\]\]/g, 'action', 'subroutine'],
  ['[(', /\)\]/g, 'action', 'cylinder'],
  ['[/', /\/\]|\\\]/g, 'action', 'slanted'],
  ['[\\', /\/\]|\\\]/g, 'action', 'slanted'],
  ['{{', /\}\}/g, 'action', 'hexagon'],
  ['(', /\)/g, 'action'],
  ['[', /\]/g, 'action'],
  ['{', /\}/g, 'decision'],
  ['>', /\]/g, 'note'],
];

const V11_SHAPES: Record<string, Shape> = {
  rect: 'action', rectangle: 'action', proc: 'action', process: 'action', rounded: 'action', event: 'action',
  stadium: 'stadium', pill: 'stadium', terminal: 'stadium',
  circle: 'circle', circ: 'circle',
  'dbl-circ': 'end', 'double-circle': 'end', 'fr-circ': 'end', 'framed-circle': 'end', stop: 'end',
  'sm-circ': 'start', 'small-circle': 'start', start: 'start',
  diam: 'decision', diamond: 'decision', decision: 'decision', question: 'decision',
  fork: 'fork', join: 'fork',
  comment: 'note', brace: 'note', 'brace-r': 'note', braces: 'note', 'brace-l': 'note', 'flag': 'note', 'asym': 'note',
};

class Cursor {
  i = 0;
  constructor(readonly s: string) {}

  ws(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i] ?? '')) this.i++;
  }

  rest(): string {
    return this.s.slice(this.i);
  }

  sticky(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.i;
    const m = re.exec(this.s);
    if (m) this.i = re.lastIndex;
    return m;
  }

  startsWith(t: string): boolean {
    return this.s.startsWith(t, this.i);
  }

  /** Reads up to (not including) the closer, honoring a leading quoted string. */
  until(closer: RegExp): string | undefined {
    const start = this.i;
    let from = this.i;
    while (this.s[from] === ' ') from++;
    if (this.s[from] === '"') {
      const q = this.s.indexOf('"', from + 1);
      if (q !== -1) from = q + 1;
    }
    closer.lastIndex = from;
    const found = closer.exec(this.s);
    if (!found) return undefined;
    this.i = closer.lastIndex;
    return this.s.slice(start, found.index);
  }
}

/** Their `#f9f;` is a colour and the end of the statement, not the code of a character. */
const STYLE_WORD = /^\s*(?:classDef|style|linkStyle)\s/;
const STYLE_CLASS = new RegExp(CLASS_REF, 'y');

/** Whether the `;` at `at` ends the code of a character, `#9829;`, and not the statement. */
function endsCode(text: string, at: number): boolean {
  let from = at;
  while (from > 0 && /\w/.test(text.charAt(from - 1))) from--;
  return from < at && text[from - 1] === '#';
}

/** Statements split on newlines and `;` outside quotes. */
function statements(src: MermaidSource): string[] {
  const out: string[] = [];
  const text = src.lines.map((l) => l.text.trim()).join('\n');
  let start = 0;
  let quoted = false;
  let isStyle: boolean | undefined;
  const isEnd = (at: number): boolean => {
    if (text[at] === '\n') return true;
    if (text[at] !== ';') return false;
    if (!endsCode(text, at)) return true;
    isStyle ??= STYLE_WORD.test(text.slice(start, at));
    return isStyle;
  };
  for (let at = 0; at <= text.length; at++) {
    if (text[at] === '"') quoted = !quoted;
    if (at < text.length && (quoted || !isEnd(at))) continue;
    const statement = text.slice(start, at).trim();
    if (statement) out.push(statement);
    start = at + 1;
    isStyle = undefined;
  }
  return out;
}

/** The heads that are not the usual arrow. */
const ENDS: Record<string, EdgeMarker> = { o: 'circle-filled', x: 'cross' };

function linkKind(left: string | undefined, line: string, head: string | undefined): Link {
  const dotted = line.includes('.');
  const thick = line.startsWith('=');
  if (line.startsWith('~')) return { kind: 'plain', reverse: false, invisible: true, look: {} };
  const at = (field: 'start' | 'end', mark: string | undefined): Look => {
    const marker = mark && pick(ENDS, mark);
    return marker ? { [field]: marker } : {};
  };
  const look: Look = thick ? { weight: 'thick' } : {};
  const l = left !== undefined;
  const r = head !== undefined;
  if (l && r) return { kind: 'both', reverse: false, invisible: false, look: { ...look, ...(dotted ? { line: 'dashed' } : {}), ...at('start', left), ...at('end', head) } };
  if (l || r) return { kind: dotted ? 'ret' : 'flow', reverse: l, invisible: false, look: { ...look, ...at('end', left ?? head) } };
  return { kind: dotted ? 'ret' : 'plain', reverse: false, invisible: false, look };
}

/** `e1@{ animate: true }`; nothing for what is not a movement. */
function movementOf({ animate, animation, ...rest }: Record<string, string>): Look | undefined {
  if (Object.keys(rest).length > 0 || (animate === undefined && animation === undefined)) return undefined;
  if (animate === 'false') return {};
  return { motion: 'dashes', ...(animation === 'fast' || animation === 'slow' ? { speed: animation } : {}) };
}

const PLAIN_LINK = /(<|o(?=[-=])|x(?=[-=]))?(-{2,}|={2,}|-\.+-|~{3,})(>|o(?![\w\u00C0-\uFFFF])|x(?![\w\u00C0-\uFFFF]))?/y;
const EDGE_NAME = new RegExp(String.raw`([\w-]{1,${NAME_MAX}})@(?=[-=<~ox.])`, 'y');
const TEXT_OPEN = /(<)?(--|==|-\.)(?![->=])/y;
const TEXT_CLOSE: Record<string, RegExp> = {
  '--': /(-{2,}>|-{3,}|--[ox](?=[\s\w]))/g,
  '==': /(={2,}>|={3,}|==[ox](?=[\s\w]))/g,
  '-.': /(?<!\.)(\.+->|\.+-(?!>))/g,
};

function readLink(c: Cursor): Link | undefined {
  const save = c.i;
  const plain = c.sticky(PLAIN_LINK);
  let link: Link | undefined;
  if (plain && !(plain[1] === undefined && plain[3] === undefined && (plain[2] === '--' || plain[2] === '=='))) {
    link = linkKind(plain[1], plain[2] ?? '', plain[3]);
  } else {
    c.i = save;
    const open = c.sticky(TEXT_OPEN);
    if (!open) {
      c.i = save;
      return undefined;
    }
    const close = pick(TEXT_CLOSE, open[2] ?? '');
    if (!close) return undefined;
    let from = c.i;
    while (c.s[from] === ' ') from++;
    if (c.s[from] === '"') from = Math.max(from, c.s.indexOf('"', from + 1) + 1);
    close.lastIndex = from;
    const m = close.exec(c.s);
    if (!m) {
      c.i = save;
      return undefined;
    }
    const text = c.s.slice(c.i, m.index);
    c.i = m.index + m[0].length;
    const tok = m[0];
    const head = tok.endsWith('>') ? '>' : /[ox]$/.test(tok) ? tok.at(-1) : undefined;
    link = { ...linkKind(open[1], open[2] === '-.' ? '-.-' : (open[2] ?? ''), head), label: oneLine(decodeText(text)) };
  }
  c.ws();
  if (c.startsWith('|')) {
    const bar = c.i++;
    const label = c.until(BAR);
    if (label === undefined) c.i = bar;
    else link.label = oneLine(decodeText(label));
  }
  return link;
}

function parseShapeProps(body: string): Record<string, string> {
  const props: Record<string, string> = {};
  for (const m of body.matchAll(/(?<![\w-])([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]+)/g)) {
    const k = m[1];
    const v = m[2];
    if (k && v !== undefined) props[k] = v.trim().replace(/^"|"$/g, '');
  }
  return props;
}

export function importFlowchart(src: MermaidSource, losses: Losses): FlowInput {
  const nodes = new Map<string, RawNode>();
  const inSubgraph = new Set<string>();
  const edges: RawEdge[] = [];
  const subgraphs = new Map<string, Subgraph>();
  const stack: Subgraph[] = [];
  /** What each link with a name gets by it; nothing when no statement uses the name. */
  const edgeIds = new Map<string, Look | undefined>();
  const oddShapes = new Set<string>();
  let direction: Direction | undefined;
  const pool = new IdPool();
  const styles = new MermaidStyles(losses);
  let linkCount = 0;

  const headTokens = src.headerArgs.split(';');
  direction = directionOf(headTokens[0]?.trim() || 'TB', losses);
  const extra = headTokens.slice(1).map((t) => t.trim()).filter(Boolean);

  const touch = (raw: string): RawNode => {
    let n = nodes.get(raw);
    if (!n) {
      n = { raw, shape: 'plain', explicit: false };
      nodes.set(raw, n);
    }
    const sg = stack.at(-1);
    if (sg && !inSubgraph.has(raw)) {
      inSubgraph.add(raw);
      sg.nodes.push(raw);
    }
    return n;
  };

  const readNode = (c: Cursor): string | undefined => {
    const m = c.sticky(ID);
    if (!m) return undefined;
    const raw = m[0];
    if (c.startsWith('@{')) {
      const close = c.s.indexOf('}', c.i);
      const body = c.s.slice(c.i + 2, close === -1 ? c.s.length : close);
      c.i = close === -1 ? c.s.length : close + 1;
      const props = parseShapeProps(body);
      if (edgeIds.has(raw)) {
        const movement = movementOf(props);
        edgeIds.set(raw, { ...edgeIds.get(raw), ...movement });
        if (!movement) losses.add(convertTexts().flowchart.linkProperties);
        return undefined;
      }
      const n = touch(raw);
      const shapeName = props['shape']?.toLowerCase();
      if (shapeName) {
        const shape = pick(V11_SHAPES, shapeName);
        if (!shape) oddShapes.add(shapeName);
        n.shape = shape ?? 'action';
      } else if (n.shape === 'plain') n.shape = 'action';
      if (props['label'] !== undefined) n.label = decodeText(props['label']);
      if (props['icon'] || props['img']) losses.add(convertTexts().flowchart.nodeIcons);
      n.explicit = true;
    } else {
      const n = touch(raw);
      for (const [open, close, shape, name] of BRACKETS) {
        if (!c.startsWith(open)) continue;
        const save = c.i;
        c.i += open.length;
        const text = c.until(close);
        if (text === undefined) {
          c.i = save;
          break;
        }
        n.shape = shape;
        n.label = decodeText(text);
        n.explicit = true;
        if (name) oddShapes.add(convertTexts().flowchart[name]);
        break;
      }
    }
    const styleClass = c.sticky(STYLE_CLASS)?.[1];
    if (styleClass) styles.use(raw, styleClass);
    return raw;
  };

  const readGroup = (c: Cursor): string[] => {
    const group: string[] = [];
    for (;;) {
      c.ws();
      const id = readNode(c);
      if (id === undefined) break;
      group.push(id);
      c.ws();
      if (!c.startsWith('&')) break;
      c.i++;
    }
    return group;
  };

  const graphStatement = (text: string): void => {
    const c = new Cursor(text);
    const groups: string[][] = [];
    const links: (Link & { name: string | undefined })[] = [];
    for (;;) {
      const group = readGroup(c);
      if (group.length === 0) break;
      groups.push(group);
      c.ws();
      const edgeId = c.sticky(EDGE_NAME);
      const name = edgeId?.[1];
      if (name) edgeIds.set(name, undefined);
      const link = readLink(c);
      if (!link) break;
      links.push({ ...link, name });
    }
    c.ws();
    if (c.rest()) losses.skipped(text);
    for (let k = 0; k < links.length; k++) {
      const link = links[k];
      const a = groups[k];
      const b = groups[k + 1];
      if (!link || !a || !b) continue;
      if (link.invisible) {
        linkCount += a.length * b.length;
        losses.add(convertTexts().flowchart.invisibleLinks);
        continue;
      }
      assertPieces(edges.length + a.length * b.length);
      for (const from of a) {
        for (const to of b) {
          const e: RawEdge = { ...(link.reverse ? { from: to, to: from } : { from, to }), kind: link.kind, index: linkCount++, look: link.look, name: link.name };
          if (link.label) e.label = link.label;
          edges.push(e);
        }
      }
    }
  };

  for (const stmt of [...extra, ...statements(src)]) {
    if (styles.read(stmt)) continue;
    const word = /^(\w+)/.exec(stmt)?.[1] ?? '';
    const rest = stmt.slice(word.length).trim();
    switch (word) {
      case 'subgraph': {
        const m = rest.endsWith(']') ? /^(\S+?)\s*\[(.*)\]$/.exec(rest) : null;
        let raw: string;
        let title: string;
        if (m?.[1]) {
          raw = m[1];
          title = oneLine(decodeText(m[2] ?? ''));
        } else if (rest.startsWith('"')) {
          title = oneLine(decodeText(rest));
          raw = title;
        } else {
          raw = rest || `subgraph${subgraphs.size + 1}`;
          title = oneLine(decodeText(rest));
        }
        const parent = stack.at(-1);
        const sg: Subgraph = { raw, title, nodes: [], ...(parent ? { parent: parent.raw } : {}) };
        if (!subgraphs.has(raw)) subgraphs.set(raw, sg);
        stack.push(subgraphs.get(raw) ?? sg);
        continue;
      }
      case 'end':
        if (rest === '') {
          stack.pop();
          continue;
        }
        break;
      case 'direction':
        if (stack.length > 0) losses.add(convertTexts().flowchart.subgraphDirection);
        else direction = directionOf(rest, losses) ?? direction;
        continue;
      case 'click':
      case 'call':
        losses.add(convertTexts().flowchart.interactions);
        continue;
      case 'title':
        continue;
    }
    graphStatement(stmt);
  }

  for (const sg of subgraphs.keys()) {
    const n = nodes.get(sg);
    if (n && !n.explicit) nodes.delete(sg);
  }
  for (const sg of subgraphs.values()) sg.nodes = sg.nodes.filter((raw) => nodes.has(raw));
  for (const e of edges) {
    for (const end of [e.from, e.to]) if (!nodes.has(end) && !subgraphs.has(end)) nodes.set(end, { raw: end, shape: 'plain', explicit: false });
  }
  if (nodes.size === 0) throw new Error(convertTexts().flowchart.noNodes);
  if (oddShapes.size > 0) losses.add(convertTexts().flowchart.oddShapes([...oddShapes].join(', ')));

  const ids = new Map<string, string>();
  for (const raw of nodes.keys()) ids.set(raw, pool.id(raw));
  const laneIds = new Map<string, string>();
  for (const raw of subgraphs.keys()) laneIds.set(raw, pool.fresh(toId(raw, 'lane')));

  const indeg = new Map<string, number>();
  const outdeg = new Map<string, number>();
  for (const e of edges) {
    outdeg.set(e.from, (outdeg.get(e.from) ?? 0) + 1);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }

  const outNodes: FlowNodeInput[] = [...nodes.values()].map((n) => {
    const id = ids.get(n.raw) ?? n.raw;
    const text = n.label ?? (n.shape === 'plain' ? n.raw : '');
    const flat = oneLine(text);
    const terminal = (): FlowNodeKind | undefined => {
      if (START_WORDS.test(flat)) return 'start';
      if (END_WORDS.test(flat)) return 'end';
      if (flat !== '') return undefined;
      const i = indeg.get(n.raw) ?? 0;
      const o = outdeg.get(n.raw) ?? 0;
      if (i === 0) return 'start';
      return o === 0 ? 'end' : 'start';
    };
    let kind: FlowNodeKind = 'action';
    if (n.shape === 'decision') kind = 'decision';
    else if (n.shape === 'note') kind = 'note';
    else if (n.shape === 'fork') kind = 'fork';
    else if (n.shape === 'end') kind = 'end';
    else if (n.shape === 'start') kind = 'start';
    else if (n.shape === 'circle' || n.shape === 'stadium') kind = terminal() ?? 'action';
    const node: FlowNodeInput = { id, kind };
    if (kind === 'action') {
      const [first, ...more] = text.split('\n').map((l) => l.trim()).filter(Boolean);
      if (first) node.label = first;
      if (more.length > 0) node.sub = more.join(' ');
    } else if (flat) node.label = flat;
    return { ...node, ...styles.box(n.raw) };
  });

  const lanes: FlowLaneInput[] = [];
  const firstNodeOf = new Map<string, string | undefined>();
  // The inner ones come after the one that holds them, so from the end each one knows what is inside of it.
  for (const { raw, nodes: own, parent } of [...subgraphs.values()].reverse()) {
    const first = own[0] === undefined ? firstNodeOf.get(raw) : ids.get(own[0]);
    firstNodeOf.set(raw, first);
    if (parent !== undefined && first !== undefined) firstNodeOf.set(parent, first);
  }
  for (const sg of subgraphs.values()) {
    const laneId = laneIds.get(sg.raw) ?? sg.raw;
    if (sg.parent !== undefined) losses.add(convertTexts().flowchart.nestedSubgraph(sg.title, subgraphs.get(sg.parent)?.title ?? sg.parent));
    if (sg.nodes.length === 0) continue;
    lanes.push({ id: laneId, title: sg.title, nodes: sg.nodes.map((raw) => ids.get(raw) ?? raw) });
  }

  const nodeIds = new Set(outNodes.map((n) => n.id));
  const mapped: EdgeInput[] = edges.map((e) => {
    const out: EdgeInput = { from: ids.get(e.from) ?? e.from, to: ids.get(e.to) ?? e.to, kind: e.kind };
    if (e.label) out.label = e.label;
    return { ...out, ...styles.link(e.index, e.look), ...(e.name && edgeIds.get(e.name)) };
  });
  const outEdges = redirectContainerEnds(mapped, nodeIds, firstNodeOf, losses).map((e): EdgeInput => {
    const { kind, ...plain } = e;
    return kind === 'flow' ? plain : e;
  });
  if ([...edgeIds.values()].includes(undefined)) losses.add(convertTexts().flowchart.linkIds);
  styles.report();

  const spec: FlowInput = { type: 'flow', ...baseFields(src), ...styles.definitions(), nodes: outNodes, edges: outEdges };
  if (direction) spec.direction = direction;
  if (lanes.length > 0) spec.lanes = lanes;
  return spec;
}
