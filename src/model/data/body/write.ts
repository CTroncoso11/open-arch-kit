import type { BodyFormat } from 'oak-format/engine/model/data/types.js';
import type { BodyNode } from 'oak-format/engine/model/data/body/types.js';
import { XML_TEXT } from 'oak-format/engine/model/data/body/xml.js';

export type DataFormat = Extract<BodyFormat, 'json' | 'xml' | 'yaml' | 'csv' | 'form'>;

const XML_NAME = /^[\p{L}_][\p{L}\p{N}_.-]*$/u;
const ENTITIES = new Map([['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;']]);

const childrenOf = (node: BodyNode): BodyNode[] => node.children ?? [];
const literal = (node: BodyNode): string => (node.kind === 'text' ? JSON.stringify(node.value ?? '') : (node.value ?? 'null'));
const emptyMark = (node: BodyNode): string => (node.kind === 'list' ? '[]' : '{}');

function json(node: BodyNode, pad: string): string {
  if (!node.children) return literal(node);
  if (!node.children.length) return emptyMark(node);
  const inner = `${pad}  `;
  const rows = node.children.map((child) => `${inner}${node.kind === 'object' ? `${JSON.stringify(child.key ?? '')}: ` : ''}${json(child, inner)}`);
  const [open, close] = node.kind === 'list' ? ['[', ']'] : ['{', '}'];
  return `${open}\n${rows.join(',\n')}\n${pad}${close}`;
}

const escaped = (text: string): string => text.replace(/[&<>"]/g, (char) => ENTITIES.get(char) ?? char);
/** A name that XML cannot say keeps its words, so a private one stays private. */
const xmlName = (key: string): string => (XML_NAME.test(key) ? key : `_${key.replace(/[^\p{L}\p{N}_.-]+/gu, '_')}`);
const itemName = (name: string): string => (name.length > 1 && name.endsWith('s') ? name.slice(0, -1) : 'item');

function xml(node: BodyNode, name: string, pad: string): string {
  const all = childrenOf(node);
  const isAttribute = (child: BodyNode): boolean => node.kind === 'object' && !child.children && (child.key ?? '').startsWith('@');
  const attributes = all
    .filter(isAttribute)
    .map((child) => ` ${xmlName((child.key ?? '').slice(1))}="${escaped(child.value ?? '')}"`)
    .join('');
  const open = `${pad}<${name}${attributes}`;
  if (!node.children) return node.kind === 'null' || !node.value ? `${open}/>` : `${open}>${escaped(node.value)}</${name}>`;
  const rest = all.filter((child) => !isAttribute(child));
  const [only] = rest;
  if (rest.length === 1 && only?.key === XML_TEXT) return `${open}>${escaped(only.value ?? '')}</${name}>`;
  const rows = rest.flatMap((child) => {
    if (node.kind === 'list') return [xml(child, itemName(name), `${pad}  `)];
    if (child.key === XML_TEXT) return [`${pad}  ${escaped(child.value ?? '')}`];
    const key = xmlName(child.key ?? '');
    /* A list that is not named as its items is written by repeating the name. */
    const repeats = child.kind === 'list' && childrenOf(child).length > 1 && itemName(key) === 'item';
    return repeats ? childrenOf(child).map((item) => xml(item, key, `${pad}  `)) : [xml(child, key, `${pad}  `)];
  });
  return rows.length ? `${open}>\n${rows.join('\n')}\n${pad}</${name}>` : `${open}/>`;
}

const PLAIN = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_ @./-]*[\p{L}\p{N}_@./-])?$/u;
const RESERVED = /^(?:true|false|null|yes|no|on|off|y|n|~|[\d.e+-]+)$/i;
const yamlText = (text: string): string => (PLAIN.test(text) && !RESERVED.test(text) ? text : JSON.stringify(text));
const yamlScalar = (node: BodyNode): string => {
  if (node.children) return emptyMark(node);
  return node.kind === 'text' ? yamlText(node.value ?? '') : literal(node);
};

function yaml(node: BodyNode, pad: string): string {
  if (!node.children?.length) return `${pad}${yamlScalar(node)}`;
  return node.children
    .map((child) => {
      const head = node.kind === 'list' ? `${pad}-` : `${pad}${yamlText(child.key ?? '')}:`;
      if (!child.children?.length) return `${head} ${yamlScalar(child)}`;
      const inner = yaml(child, `${pad}  `);
      return node.kind === 'list' ? `${head} ${inner.trimStart()}` : `${head}\n${inner}`;
    })
    .join('\n');
}

/** Each leaf with its whole path as its name: `cliente.correo`, `productos.0.precio`. */
function flat(node: BodyNode, path: string): [string, string][] {
  if (!node.children?.length) return [[path || 'valor', node.children || node.kind === 'null' ? '' : (node.value ?? '')]];
  return node.children.flatMap((child, i) => {
    const key = node.kind === 'list' ? String(i) : (child.key ?? '');
    return flat(child, path ? `${path}.${key}` : key);
  });
}

const csvCell = (text: string): string => (/[",;\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

function csv(tree: BodyNode): string {
  const rows = (tree.kind === 'list' ? childrenOf(tree) : [tree]).map((row) => new Map(flat(row, '')));
  const columns = [...new Set(rows.flatMap((row) => [...row.keys()]))];
  return [columns, ...rows.map((row) => columns.map((column) => row.get(column) ?? ''))].map((cells) => cells.map(csvCell).join(',')).join('\n');
}

const WRITERS: Record<DataFormat, (tree: BodyNode) => string> = {
  json: (tree) => json(tree, ''),
  xml: (tree) => `<?xml version="1.0" encoding="UTF-8"?>\n${xml(tree, xmlName(tree.key ?? 'datos'), '')}`,
  yaml: (tree) => yaml(tree, ''),
  csv,
  form: (tree) => new URLSearchParams(tree.children ? flat(tree, '') : [['valor', tree.value ?? '']]).toString(),
};

export function toFormat(tree: BodyNode, format: DataFormat): string {
  return WRITERS[format](tree);
}
