import type { Node } from 'web-tree-sitter';
import { compactText, declReader, keywordsOf, rawClass, typeName, visibilityFrom, type RawClass, type RawField, type RawMethod, type RawParam } from './class-model.js';

const TS_QUERY = '[(class_declaration) (abstract_class_declaration) (interface_declaration) (enum_declaration)] @decl';
const JS_QUERY = '(class_declaration) @decl';
const MODIFIERS = ['accessibility_modifier'];

const annotation = (node: Node | null): string | undefined => compactText(node)?.replace(/^:\s*/, '');

function memberName(node: Node): string | undefined {
  return (node.childForFieldName('name') ?? node.childForFieldName('property'))?.text;
}

function memberVisibility(node: Node, name: string): RawField['visibility'] {
  return name.startsWith('#') ? 'private' : visibilityFrom(keywordsOf(node, MODIFIERS));
}

function param(node: Node): RawParam {
  const pattern = node.childForFieldName('pattern') ?? node.childForFieldName('left') ?? node;
  const name = pattern.type === 'identifier' ? pattern.text : (compactText(pattern) ?? '_');
  const type = annotation(node.childForFieldName('type'));
  return { name: name.replace(/^\.\.\./, ''), ...(type !== undefined && { type }) };
}

function method(node: Node, owner: RawClass, inInterface: boolean): RawMethod | undefined {
  const name = memberName(node);
  if (name === undefined) return undefined;
  const words = keywordsOf(node, MODIFIERS);
  const params = (node.childForFieldName('parameters')?.namedChildren ?? []).filter((p) => p.type !== 'comment').map(param);
  const returns = annotation(node.childForFieldName('return_type'));
  const isConstructor = name === 'constructor';
  if (isConstructor) owner.fields.push(...parameterProperties(node));
  return {
    name,
    params,
    ...(returns !== undefined && { returns }),
    visibility: memberVisibility(node, name),
    isStatic: words.has('static'),
    isAbstract: inInterface || node.type === 'abstract_method_signature',
    ...(isConstructor && { isConstructor }),
  };
}

/** `constructor(private readonly repo: Repo)` declares the field `repo`. */
function parameterProperties(ctor: Node): RawField[] {
  return (ctor.childForFieldName('parameters')?.namedChildren ?? []).flatMap((p): RawField[] => {
    const words = keywordsOf(p, MODIFIERS);
    if (!words.has('private') && !words.has('protected') && !words.has('public') && !words.has('readonly')) return [];
    const { name, type } = param(p);
    return [{ name, ...(type !== undefined && { type }), visibility: visibilityFrom(words), isStatic: false }];
  });
}

function field(node: Node): RawField | undefined {
  const name = memberName(node);
  if (name === undefined) return undefined;
  const type = annotation(node.childForFieldName('type'));
  return { name, ...(type !== undefined && { type }), visibility: memberVisibility(node, name), isStatic: keywordsOf(node).has('static') };
}

const FIELD_TYPES = new Set(['public_field_definition', 'field_definition', 'property_signature']);
const METHOD_TYPES = new Set(['method_definition', 'abstract_method_signature', 'method_signature']);

function readBody(body: Node | null, owner: RawClass): void {
  const inInterface = owner.kind === 'interface';
  for (const member of body?.namedChildren ?? []) {
    if (FIELD_TYPES.has(member.type)) {
      const f = field(member);
      if (f) owner.fields.push(f);
    } else if (METHOD_TYPES.has(member.type) && (inInterface || member.type !== 'method_signature')) {
      const m = method(member, owner, inInterface);
      if (m) owner.methods.push(m);
    }
  }
}

function readHeritage(node: Node, owner: RawClass): void {
  for (const clause of node.namedChildren.filter((c) => c.type === 'class_heritage').flatMap((h) => h.namedChildren)) {
    if (clause.type === 'extends_clause') owner.bases.push(...clause.childrenForFieldName('value').map(typeName));
    if (clause.type === 'implements_clause') owner.implements.push(...clause.namedChildren.map(typeName));
  }
  for (const clause of node.namedChildren.filter((c) => c.type === 'extends_type_clause')) owner.bases.push(...clause.namedChildren.map(typeName));
}

function readDecl(node: Node, file: string): RawClass | undefined {
  const name = node.childForFieldName('name')?.text;
  if (name === undefined) return undefined;
  const kind = node.type === 'interface_declaration' ? 'interface' : node.type === 'enum_declaration' ? 'enum' : 'class';
  const owner = rawClass(name, kind, file, node);
  owner.isAbstract = node.type === 'abstract_class_declaration';
  const body = node.childForFieldName('body');
  if (kind === 'enum') {
    owner.values = (body?.namedChildren ?? []).flatMap((m) => {
      const value = m.type === 'enum_assignment' ? m.childForFieldName('name')?.text : m.type === 'property_identifier' ? m.text : undefined;
      return value === undefined ? [] : [value];
    });
    return owner;
  }
  readHeritage(node, owner);
  readBody(body, owner);
  return owner;
}

export const readTypeScriptClasses = declReader('typescript', TS_QUERY, readDecl);
export const readTsxClasses = declReader('tsx', TS_QUERY, readDecl);
export const readJavaScriptClasses = declReader('javascript', JS_QUERY, readDecl);
