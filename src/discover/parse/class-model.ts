import type { Node } from 'web-tree-sitter';
import { withMatches, type Grammar } from './engine.js';

export type Visibility = 'public' | 'protected' | 'private' | 'package';
type ClassKind = 'class' | 'interface' | 'enum';

export interface RawField {
  name: string;
  type?: string;
  visibility: Visibility;
  isStatic: boolean;
}

export interface RawParam {
  name: string;
  type?: string;
}

export interface RawMethod {
  name: string;
  params: RawParam[];
  returns?: string;
  visibility: Visibility;
  isStatic: boolean;
  isAbstract: boolean;
  /** Constructors are not drawn; their parameters still count as dependencies. */
  isConstructor?: boolean;
  /** Declared in one part of its class and written in another one (C#). */
  isPartial?: boolean;
}

/** A class, interface or enum as written in one file, before names are resolved to other classes. */
export interface RawClass {
  name: string;
  kind: ClassKind;
  isAbstract: boolean;
  file: string;
  line: number;
  /** Parents whose kind decides the relation: a class extending an interface implements it. */
  bases: string[];
  implements: string[];
  fields: RawField[];
  methods: RawMethod[];
  /** Enum members. */
  values: string[];
  /** What the parts of a class written in pieces have in common (C# `partial`): its full name. */
  partOf?: string;
}

export function rawClass(name: string, kind: ClassKind, file: string, node: Node): RawClass {
  return { name, kind, isAbstract: false, file, line: node.startPosition.row + 1, bases: [], implements: [], fields: [], methods: [], values: [] };
}

/** The bare name of a type reference: `Foo<T>`, `ns.Foo`, `Generic[T]` → `Foo`, `Foo`, `Generic`. */
export const typeName = (node: Node): string => node.text.replace(/[<[(][\s\S]*$/, '').split(/\.|::/).pop()?.trim() ?? node.text;

/** Whitespace collapsed, so a type written over several lines reads as one. */
export const compactText = (node: Node | null | undefined): string | undefined => {
  const text = node?.text.replace(/\s+/g, ' ').trim();
  return text ? text : undefined;
};

/** Anonymous keyword children of a declaration (`static`, `abstract`, `readonly`…) and modifier nodes, as text. */
export function keywordsOf(node: Node, modifierTypes: readonly string[] = []): Set<string> {
  const words = new Set<string>();
  for (const child of node.children) {
    if (!child.isNamed) words.add(child.type);
    else if (modifierTypes.includes(child.type)) for (const word of child.text.split(/\s+/)) words.add(word);
  }
  return words;
}

export function visibilityFrom(words: Set<string>, fallback: Visibility = 'public'): Visibility {
  if (words.has('private')) return 'private';
  if (words.has('protected')) return 'protected';
  if (words.has('public')) return 'public';
  if (words.has('internal')) return 'package';
  return fallback;
}

export type ClassReader = (path: string, text: string) => Promise<RawClass[] | undefined>;

/** A reader that runs `query` (one capture per declaration) and turns each captured node into a class. */
export function declReader(grammar: Grammar, query: string, read: (node: Node, file: string) => RawClass | undefined): ClassReader {
  return (path, text) =>
    withMatches(grammar, text, query, (matches) =>
      matches.flatMap((m) => {
        const node = m.captures[0]?.node;
        const decl = node ? read(node, path) : undefined;
        return decl ? [decl] : [];
      }),
    );
}
