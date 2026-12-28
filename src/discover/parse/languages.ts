import type { Grammar } from './engine.js';

/** A language family: it decides how manifests, services and imports are read. Kotlin is `java`, C# and VB are `dotnet`. */
export type Lang = 'js' | 'python' | 'go' | 'java' | 'dotnet' | 'ruby' | 'php' | 'rust';

/**
 * How a language's imports are found. The query uses these captures:
 * `@module` a module, package or namespace name; `@member` a name joined to `@module` with `memberSep`;
 * `@path` a file path relative to the file or its package; `@relpath` a path relative to the file only;
 * `@declare` a package or namespace the file declares; `@at` the node whose first line is the evidence.
 * Captures that start with `_` only feed predicates.
 */
export interface QuerySpec {
  grammar: Grammar;
  query: string;
  memberSep?: string;
  /** Names are identifiers: whitespace inside them (line breaks in a long name) is dropped. */
  compact?: boolean;
  /** Only the `<script>` blocks of the file are code (Vue, Svelte). */
  scriptBlocks?: boolean;
}

const stringArg = (capture: string): string => `[(string (string_fragment) @${capture}) (template_string . (string_fragment) @${capture} .)]`;

const JS_QUERY = `
(import_statement source: (string (string_fragment) @module)) @at
(export_statement source: (string (string_fragment) @module)) @at
(call_expression function: (import) arguments: (arguments . ${stringArg('module')} .)) @at
(call_expression function: (identifier) @_fn arguments: (arguments . ${stringArg('module')} .) (#eq? @_fn "require")) @at
`;
const TS_QUERY = `${JS_QUERY}
(import_require_clause source: (string (string_fragment) @module)) @at
`;

const PYTHON_QUERY = `
(import_statement name: [(dotted_name) @module (aliased_import name: (dotted_name) @module)]) @at
(import_from_statement module_name: (dotted_name) @module) @at
(import_from_statement module_name: (relative_import (dotted_name)) @module) @at
(import_from_statement module_name: (relative_import . (import_prefix) .) @module name: [(dotted_name) @member (aliased_import name: (dotted_name) @member)]) @at
(import_from_statement module_name: (relative_import . (import_prefix) .) @module (wildcard_import)) @at
`;

const GO_QUERY = `
(import_spec path: [(interpreted_string_literal (interpreted_string_literal_content) @module) (raw_string_literal (raw_string_literal_content) @module)]) @at
`;

const JAVA_QUERY = `
(package_declaration [(scoped_identifier) (identifier)] @declare)
(import_declaration [(scoped_identifier) (identifier)] @module) @at
`;

const KOTLIN_QUERY = `
(package_header (qualified_identifier) @declare)
(import (qualified_identifier) @module) @at
`;

const CSHARP_QUERY = `
(namespace_declaration name: (_) @declare)
(file_scoped_namespace_declaration name: (_) @declare)
(using_directive [(qualified_name) (identifier)] @module .) @at
`;

const PHP_STRING = (capture: string): string => `[(string (string_content) @${capture}) (encapsed_string . (string_content) @${capture} .)]`;
const PHP_REQUIRES = ['require_expression', 'require_once_expression', 'include_expression', 'include_once_expression'];
const PHP_QUERY = `
(namespace_definition name: (namespace_name) @declare)
(namespace_use_declaration (namespace_use_clause . [(qualified_name) (name)] @module)) @at
(namespace_use_declaration (namespace_name) @module body: (namespace_use_group (namespace_use_clause . [(qualified_name) (name)] @member))) @at
${PHP_REQUIRES.map((t) => `(${t} ${PHP_STRING('path')}) @at`).join('\n')}
${PHP_REQUIRES.map((t) => `(${t} (binary_expression left: (name) @_dir right: ${PHP_STRING('relpath')} (#eq? @_dir "__DIR__"))) @at`).join('\n')}
`;

const RUBY_ARG = (capture: string): string => `(argument_list . (string . (string_content) @${capture} .) .)`;
const RUBY_QUERY = `
(call method: (identifier) @_fn arguments: ${RUBY_ARG('module')} (#eq? @_fn "require")) @at
(call method: (identifier) @_fn arguments: ${RUBY_ARG('relpath')} (#eq? @_fn "require_relative")) @at
`;

const RUST_QUERY = `
(use_declaration argument: [(scoped_identifier) (identifier)] @module) @at
(use_declaration argument: (use_as_clause path: (_) @module)) @at
(use_declaration argument: (use_wildcard . (_) @module)) @at
(use_declaration argument: (scoped_use_list path: (_) @module list: (use_list [(scoped_identifier) (identifier) (scoped_use_list) (use_wildcard) (self)] @member))) @at
`;

const TS: QuerySpec = { grammar: 'typescript', query: TS_QUERY };

const BY_EXTENSION: [RegExp, Lang, QuerySpec | undefined][] = [
  [/\.[cm]?ts$/, 'js', TS],
  [/\.tsx$/, 'js', { grammar: 'tsx', query: TS_QUERY }],
  [/\.(?:[cm]?js|jsx)$/, 'js', { grammar: 'javascript', query: JS_QUERY }],
  [/\.(?:vue|svelte)$/, 'js', { ...TS, scriptBlocks: true }],
  [/\.py$/, 'python', { grammar: 'python', query: PYTHON_QUERY, memberSep: '', compact: true }],
  [/\.go$/, 'go', { grammar: 'go', query: GO_QUERY }],
  [/\.java$/, 'java', { grammar: 'java', query: JAVA_QUERY, compact: true }],
  [/\.kts?$/, 'java', { grammar: 'kotlin', query: KOTLIN_QUERY, compact: true }],
  [/\.cs$/, 'dotnet', { grammar: 'csharp', query: CSHARP_QUERY, compact: true }],
  [/\.(?:vb|fs)$/, 'dotnet', undefined],
  [/\.php$/, 'php', { grammar: 'php', query: PHP_QUERY, memberSep: '\\', compact: true }],
  [/\.rb$/, 'ruby', { grammar: 'ruby', query: RUBY_QUERY }],
  [/\.rs$/, 'rust', { grammar: 'rust', query: RUST_QUERY, memberSep: '::', compact: true }],
];

const entryOf = (path: string): [RegExp, Lang, QuerySpec | undefined] | undefined => BY_EXTENSION.find(([re]) => re.test(path));

export const langOf = (path: string): Lang | undefined => entryOf(path)?.[1];

/** How to read the imports of a file; `undefined` when its language has no grammar. */
export const querySpecOf = (path: string): QuerySpec | undefined => entryOf(path)?.[2];

/** The separator of package or namespace names, for languages that resolve imports by declared names. */
export const NAMESPACE_SEP: Partial<Record<Lang, string>> = { java: '.', dotnet: '.', php: '\\' };
