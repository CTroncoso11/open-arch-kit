import type { Node } from 'web-tree-sitter';
import { compactText, declReader, keywordsOf, rawClass, typeName, visibilityFrom, type RawClass, type RawField, type RawParam, type Visibility } from './class-model.js';

interface Dialect {
  modifiers: string[];
  memberDefault: Visibility;
  /** Declaration node type → class kind. */
  kinds: Record<string, RawClass['kind']>;
  enumMember: string;
  /** C# lists every parent in one `base_list`: whether each one is a base or an interface is decided when names resolve. */
  readParents(node: Node, owner: RawClass): void;
}

const query = (d: Dialect): string => `[${Object.keys(d.kinds).map((t) => `(${t})`).join(' ')}] @decl`;

const typeList = (node: Node | null | undefined): string[] =>
  (node?.namedChildren ?? []).flatMap((c) => (c.type === 'type_list' ? c.namedChildren : [c])).filter((c) => c.type !== 'type_arguments').map(typeName);

const JAVA: Dialect = {
  modifiers: ['modifiers'],
  memberDefault: 'package',
  kinds: { class_declaration: 'class', record_declaration: 'class', interface_declaration: 'interface', enum_declaration: 'enum' },
  enumMember: 'enum_constant',
  readParents(node, owner) {
    owner.bases.push(...typeList(node.childForFieldName('superclass')));
    owner.implements.push(...typeList(node.childForFieldName('interfaces')));
    owner.bases.push(...typeList(node.namedChildren.find((c) => c.type === 'extends_interfaces')));
  },
};

const CSHARP: Dialect = {
  modifiers: ['modifier'],
  memberDefault: 'private',
  kinds: { class_declaration: 'class', struct_declaration: 'class', record_declaration: 'class', interface_declaration: 'interface', enum_declaration: 'enum' },
  enumMember: 'enum_member_declaration',
  readParents(node, owner) {
    owner.bases.push(...typeList(node.namedChildren.find((c) => c.type === 'base_list')));
  },
};

function params(list: Node | null): RawParam[] {
  return (list?.namedChildren ?? []).flatMap((p): RawParam[] => {
    const name = p.childForFieldName('name')?.text ?? p.namedChildren.find((c) => c.type === 'variable_declarator')?.text;
    if (name === undefined) return [];
    const type = compactText(p.childForFieldName('type'));
    return [{ name, ...(type !== undefined && { type }) }];
  });
}

function readMember(member: Node, owner: RawClass, d: Dialect): void {
  const words = keywordsOf(member, d.modifiers);
  const inInterface = owner.kind === 'interface';
  const visibility = visibilityFrom(words, inInterface ? 'public' : d.memberDefault);
  const isStatic = words.has('static') || words.has('const');
  switch (member.type) {
    case 'field_declaration':
    case 'constant_declaration': {
      const holder = member.namedChildren.find((c) => c.type === 'variable_declaration') ?? member;
      const type = compactText(holder.childForFieldName('type'));
      for (const declarator of holder.namedChildren.filter((c) => c.type === 'variable_declarator')) {
        const name = declarator.childForFieldName('name')?.text ?? declarator.namedChildren[0]?.text;
        if (name !== undefined) owner.fields.push({ name, ...(type !== undefined && { type }), visibility, isStatic });
      }
      return;
    }
    case 'property_declaration': {
      const name = member.childForFieldName('name')?.text;
      const type = compactText(member.childForFieldName('type'));
      if (name !== undefined) owner.fields.push({ name, ...(type !== undefined && { type }), visibility, isStatic });
      return;
    }
    case 'method_declaration':
    case 'constructor_declaration': {
      const name = member.childForFieldName('name')?.text;
      if (name === undefined) return;
      const returns = compactText(member.childForFieldName('returns') ?? member.childForFieldName('type'));
      const isConstructor = member.type === 'constructor_declaration';
      const hasBody = member.childForFieldName('body') !== null;
      owner.methods.push({
        name,
        params: params(member.childForFieldName('parameters')),
        ...(returns !== undefined && { returns }),
        visibility,
        isStatic,
        isAbstract: words.has('abstract') || (inInterface && !hasBody && !isStatic),
        ...(isConstructor && { isConstructor }),
        ...(words.has('partial') && { isPartial: true }),
      });
      return;
    }
  }
}

/** Members of a body, including those after the constants of a Java enum. */
const membersOf = (body: Node | null): Node[] =>
  (body?.namedChildren ?? []).flatMap((c) => (c.type === 'enum_body_declarations' || c.type === 'enum_member_declaration_list' ? c.namedChildren : [c]));

function recordFields(node: Node, d: Dialect): RawField[] {
  return params(node.childForFieldName('parameters') ?? node.namedChildren.find((c) => c.type === 'parameter_list') ?? null).map((p) => ({
    ...p,
    visibility: d === JAVA ? 'private' : 'public',
    isStatic: false,
  }));
}

const TYPE_PARAMETERS = 'type_parameter_list';
const NAMESPACES = new Set(['namespace_declaration', 'file_scoped_namespace_declaration']);

/** The name of a C# type with all that makes it another type: its namespace, the types it is in, its kind and its number of type parameters. */
function fullName(node: Node): string {
  const names: string[] = [];
  let top = node;
  for (let at: Node | null = node; at; at = at.parent) {
    top = at;
    const name = at.childForFieldName('name');
    if (NAMESPACES.has(at.type)) names.unshift(name?.text ?? '');
    else if (name && CSHARP.kinds[at.type]) {
      const generics = at.namedChildren.find((c) => c.type === TYPE_PARAMETERS)?.namedChildren.length ?? 0;
      names.unshift(`${at.type} ${name.text}/${generics}`);
    }
  }
  // `namespace X;` stands beside the types it holds.
  const beside = top.namedChildren.find((c) => c.type === 'file_scoped_namespace_declaration' && c.endIndex <= node.startIndex);
  return [...(beside ? [beside.childForFieldName('name')?.text ?? ''] : []), ...names].join('.');
}

function readDecl(node: Node, file: string, d: Dialect): RawClass | undefined {
  const name = node.childForFieldName('name')?.text;
  const kind = d.kinds[node.type];
  if (name === undefined || kind === undefined) return undefined;
  const owner = rawClass(name, kind, file, node);
  const words = keywordsOf(node, d.modifiers);
  owner.isAbstract = words.has('abstract');
  if (d === CSHARP && words.has('partial')) owner.partOf = fullName(node);
  d.readParents(node, owner);
  if (node.type === 'record_declaration') owner.fields.push(...recordFields(node, d));
  for (const member of membersOf(node.childForFieldName('body'))) {
    if (member.type === d.enumMember) {
      const value = member.childForFieldName('name')?.text;
      if (value !== undefined) owner.values.push(value);
    } else readMember(member, owner, d);
  }
  return owner;
}

export const readJavaClasses = declReader('java', query(JAVA), (node, file) => readDecl(node, file, JAVA));
export const readCSharpClasses = declReader('csharp', query(CSHARP), (node, file) => readDecl(node, file, CSHARP));
