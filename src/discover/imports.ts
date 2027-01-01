import type { Node, QueryMatch } from 'web-tree-sitter';
import { evidence, type Evidence, type SourceFile } from './model.js';
import { withMatches } from './parse/engine.js';
import { querySpecOf, type QuerySpec } from './parse/languages.js';

export { langOf, type Lang } from './parse/languages.js';

/** `module`: a package, module or namespace name. `path`: a file path, relative to the file (when it starts with `.`) or to its package. */
type ImportKind = 'module' | 'path';

/** An import as written in the code, with the line that holds it. */
export interface RawImport {
  spec: string;
  kind: ImportKind;
  evidence: Evidence;
}

/** What one source file imports and which packages or namespaces it declares. */
export interface FileFacts {
  imports: RawImport[];
  declares: string[];
}

const SCRIPT_BLOCK = /(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi;
const NOT_NEWLINE = /[^\n]/g;

/** Keeps only the `<script>` blocks; the rest becomes spaces so that lines and columns do not move. */
function scriptOnly(content: string): string {
  let out = '';
  let last = 0;
  for (const m of content.matchAll(SCRIPT_BLOCK)) {
    const start = (m.index ?? 0) + (m[1]?.length ?? 0);
    out += content.slice(last, start).replace(NOT_NEWLINE, ' ') + (m[2] ?? '');
    last = start + (m[2]?.length ?? 0);
  }
  return out + content.slice(last).replace(NOT_NEWLINE, ' ');
}

/** The full name of a declaration, with the names of the declarations of the same kind that enclose it (nested C# namespaces). */
function declaredName(node: Node, clean: (text: string) => string): string {
  const decl = node.parent;
  const names = [clean(node.text)];
  for (let up = decl?.parent; decl && up; up = up.parent) {
    if (up.type !== decl.type) continue;
    const outer = up.childForFieldName('name');
    if (outer) names.unshift(clean(outer.text));
  }
  return names.join('.');
}

function readMatches(file: SourceFile, spec: QuerySpec, lines: string[], matches: QueryMatch[]): FileFacts {
  const clean = (text: string): string => (spec.compact ? text.replace(/\s+/g, '') : text);
  const facts: FileFacts = { imports: [], declares: [] };
  for (const match of matches) {
    const nodes = new Map(match.captures.map((c) => [c.name, c.node]));
    const declared = nodes.get('declare');
    if (declared) facts.declares.push(declaredName(declared, clean));
    const module = nodes.get('module');
    const path = nodes.get('path');
    const relpath = nodes.get('relpath');
    const target = module ?? path ?? relpath;
    if (!target) continue;
    const member = nodes.get('member');
    let text = clean(target.text);
    if (module && member) text = `${text}${spec.memberSep ?? '.'}${clean(member.text)}`;
    if (relpath && !text.startsWith('.')) text = `./${text.replace(/^\/+/, '')}`;
    if (text === '') continue;
    const row = (nodes.get('at') ?? target).startPosition.row;
    facts.imports.push({ spec: text, kind: module ? 'module' : 'path', evidence: evidence(file.path, row + 1, lines[row] ?? '') });
  }
  facts.declares = [...new Set(facts.declares)];
  return facts;
}

/** Imports and declarations of a source file, read from its syntax tree: comments and plain strings never count. */
export async function scanImports(file: SourceFile): Promise<FileFacts> {
  const spec = querySpecOf(file.path);
  const empty: FileFacts = { imports: [], declares: [] };
  if (!spec) return empty;
  const text = spec.scriptBlocks ? scriptOnly(file.content) : file.content;
  const lines = file.content.split(/\r?\n/);
  return (await withMatches(spec.grammar, text, spec.query, (matches) => readMatches(file, spec, lines, matches))) ?? empty;
}

/** What each file imports, one after the other. */
export async function scanAll(files: readonly SourceFile[]): Promise<FileFacts[]> {
  const found: FileFacts[] = [];
  for (const file of files) found.push(await scanImports(file));
  return found;
}
