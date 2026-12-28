import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Language, Parser, Query, type QueryMatch } from 'web-tree-sitter';

export type Grammar = 'typescript' | 'tsx' | 'javascript' | 'python' | 'go' | 'java' | 'kotlin' | 'csharp' | 'ruby' | 'php' | 'rust';

const VSCODE_WASM = '@vscode/tree-sitter-wasm/wasm';
const WASM: Record<Grammar, string> = {
  typescript: `${VSCODE_WASM}/tree-sitter-typescript.wasm`,
  tsx: `${VSCODE_WASM}/tree-sitter-tsx.wasm`,
  javascript: `${VSCODE_WASM}/tree-sitter-javascript.wasm`,
  python: `${VSCODE_WASM}/tree-sitter-python.wasm`,
  go: `${VSCODE_WASM}/tree-sitter-go.wasm`,
  java: `${VSCODE_WASM}/tree-sitter-java.wasm`,
  csharp: `${VSCODE_WASM}/tree-sitter-c-sharp.wasm`,
  ruby: `${VSCODE_WASM}/tree-sitter-ruby.wasm`,
  php: `${VSCODE_WASM}/tree-sitter-php.wasm`,
  rust: `${VSCODE_WASM}/tree-sitter-rust.wasm`,
  kotlin: '@tree-sitter-grammars/tree-sitter-kotlin/tree-sitter-kotlin.wasm',
};

/** Larger sources are generated or vendored code: they are not parsed. */
const MAX_PARSE_CHARS = 512 * 1024;
const PARSE_BUDGET_MS = 2000;

interface LoadedGrammar {
  parser: Parser;
  language: Language;
  queries: Map<string, Query>;
}

const requireFromHere = createRequire(import.meta.url);
let runtime: Promise<void> | undefined;
const grammars = new Map<Grammar, Promise<LoadedGrammar | undefined>>();

async function loadGrammar(grammar: Grammar): Promise<LoadedGrammar | undefined> {
  runtime ??= Parser.init();
  await runtime;
  let path: string;
  try {
    path = requireFromHere.resolve(WASM[grammar]);
  } catch {
    return undefined;
  }
  const language = await Language.load(new Uint8Array(await readFile(path)));
  const parser = new Parser();
  parser.setLanguage(language);
  return { parser, language, queries: new Map() };
}

function grammarFor(grammar: Grammar): Promise<LoadedGrammar | undefined> {
  let loading = grammars.get(grammar);
  if (!loading) {
    loading = loadGrammar(grammar);
    grammars.set(grammar, loading);
  }
  return loading;
}

function queryFor(loaded: LoadedGrammar, source: string): Query {
  let query = loaded.queries.get(source);
  if (!query) {
    query = new Query(loaded.language, source);
    loaded.queries.set(source, query);
  }
  return query;
}

/** True when the grammar's .wasm can be found (an optional grammar may be missing). */
export async function hasGrammar(grammar: Grammar): Promise<boolean> {
  return (await grammarFor(grammar)) !== undefined;
}

/**
 * Parses `text` and hands the query matches to `read` while the tree is alive; the tree is freed afterwards.
 * Returns `undefined` when the grammar is missing, the text is too large or parsing runs out of time.
 */
export async function withMatches<T>(grammar: Grammar, text: string, query: string, read: (matches: QueryMatch[]) => T): Promise<T | undefined> {
  if (text.length > MAX_PARSE_CHARS) return undefined;
  const loaded = await grammarFor(grammar);
  if (!loaded) return undefined;
  const deadline = performance.now() + PARSE_BUDGET_MS;
  const tree = loaded.parser.parse(text, null, { progressCallback: () => performance.now() > deadline });
  if (!tree) {
    loaded.parser.reset();
    return undefined;
  }
  try {
    return read(queryFor(loaded, query).matches(tree.rootNode));
  } finally {
    tree.delete();
  }
}
