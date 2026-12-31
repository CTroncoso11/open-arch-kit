import { type Losses, type MindmapInput } from '../shared.js';
import { baseFields, decodeText, type MermaidSource, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type MindNodeInput = MindmapInput['root'];

interface Node {
  label: string;
  children: Node[];
}

const SHAPED = /^[^\s([{)]*?\s*(\(\(|\(-|\{\{|\)\)|\(|\[|\))([\s\S]*?)(\)\)|-\)|\}\}|\(\(|\)|\]|\()$/;

function nodeLabel(text: string, losses: Losses): string {
  const m = SHAPED.exec(text);
  if (!m) return oneLine(decodeText(text));
  if (m[1] !== '[') losses.add(convertTexts().mindmap.shapes);
  return oneLine(decodeText(m[2] ?? ''));
}

const indentOf = (s: string): number => {
  let n = 0;
  for (const c of s) {
    if (c === ' ') n++;
    else if (c === '\t') n += 4;
    else break;
  }
  return n;
};

/** The lines, with those of a text in "`…`" as one. */
function withWholeTexts(lines: readonly string[]): string[] {
  const out: string[] = [];
  const last = lines.reduce((found, line, i) => (line.includes('`"') ? i : found), -1);
  for (let i = 0; i < lines.length; i++) {
    let whole = lines[i] ?? '';
    const opens = whole.lastIndexOf('"`');
    if (opens !== -1 && !whole.includes('`"', opens + 2)) while (i < last) {
      const next = lines[++i] ?? '';
      whole += `\n${next.trim()}`;
      if (next.includes('`"')) break;
    }
    out.push(whole);
  }
  return out;
}

export function importMindmap(src: MermaidSource, losses: Losses): MindmapInput {
  let root: Node | undefined;
  const stack: { indent: number; node: Node }[] = [];

  for (const text of withWholeTexts(src.lines.map((line) => line.text))) {
    if (!text.trim()) continue;
    const indent = indentOf(text);
    let body = text.trim();
    if (/^::icon\(/.test(body)) {
      losses.add(convertTexts().mindmap.icons);
      continue;
    }
    if (/^:::/.test(body)) {
      losses.add(convertTexts().mindmap.styleClasses);
      continue;
    }
    body = body.replace(/\s*:::[\w\s-]+$/, () => {
      losses.add(convertTexts().mindmap.styleClasses);
      return '';
    });
    const node: Node = { label: nodeLabel(body, losses), children: [] };
    while (stack.length > 0 && (stack.at(-1)?.indent ?? 0) >= indent) stack.pop();
    const parent = stack.at(-1)?.node;
    if (!root) root = node;
    else if (parent) parent.children.push(node);
    else {
      losses.add(convertTexts().mindmap.severalRoots);
      root.children.push(node);
    }
    stack.push({ indent, node });
  }

  if (!root) throw new Error(convertTexts().mindmap.empty);
  const out = (n: Node): MindNodeInput => (n.children.length > 0 ? { label: n.label, children: n.children.map(out) } : { label: n.label });
  return { type: 'mindmap', ...baseFields(src), root: out(root) };
}
