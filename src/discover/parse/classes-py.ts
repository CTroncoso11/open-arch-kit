import type { Node } from 'web-tree-sitter';
import { compactText, declReader, rawClass, typeName, type RawClass, type RawField, type RawMethod, type RawParam, type Visibility } from './class-model.js';

const QUERY = '(class_definition) @decl';
const ENUM_BASES = new Set(['Enum', 'IntEnum', 'StrEnum', 'Flag', 'IntFlag']);
const INTERFACE_BASES = new Set(['Protocol']);
const ABSTRACT_BASES = new Set(['ABC']);
const IGNORED_BASES = new Set(['object', 'Generic']);
const RECEIVERS = new Set(['self', 'cls']);

const pyType = (node: Node | null): string | undefined => compactText(node)?.replace(/^["']|["']$/g, '');

function visibilityOf(name: string): Visibility {
  if (name.startsWith('__') && !name.endsWith('__')) return 'private';
  return name.startsWith('_') ? 'protected' : 'public';
}

const isDunder = (name: string): boolean => name.startsWith('__') && name.endsWith('__');

function param(node: Node): RawParam | undefined {
  if (node.type === 'identifier') return { name: node.text };
  const nameNode = node.childForFieldName('name') ?? node.namedChildren.find((c) => c.type === 'identifier' || c.type.endsWith('splat_pattern'));
  if (!nameNode) return undefined;
  const type = pyType(node.childForFieldName('type'));
  return { name: nameNode.text.replace(/^\*+/, ''), ...(type !== undefined && { type }) };
}

function decoratorNames(node: Node): Set<string> {
  return new Set(node.namedChildren.filter((c) => c.type === 'decorator').map((d) => d.text.replace(/^@/, '').split('.').pop() ?? ''));
}

/** `self.x = value` and `self.x: T = value` in `__init__`; the type is the annotation or the type of the parameter assigned. */
function selfFields(body: Node | null, params: RawParam[]): RawField[] {
  const typeOf = new Map(params.map((p) => [p.name, p.type]));
  const seen = new Set<string>();
  return (body?.descendantsOfType('assignment') ?? []).flatMap((a): RawField[] => {
    const left = a.childForFieldName('left');
    const object = left?.childForFieldName('object');
    const attr = left?.childForFieldName('attribute')?.text;
    if (left?.type !== 'attribute' || object?.text !== 'self' || attr === undefined || seen.has(attr)) return [];
    seen.add(attr);
    const right = a.childForFieldName('right');
    const type = pyType(a.childForFieldName('type')) ?? (right?.type === 'identifier' ? typeOf.get(right.text) : undefined);
    return [{ name: attr, ...(type !== undefined && { type }), visibility: visibilityOf(attr), isStatic: false }];
  });
}

function readFunction(fn: Node, decorators: Set<string>, owner: RawClass): void {
  const name = fn.childForFieldName('name')?.text;
  if (name === undefined || (isDunder(name) && name !== '__init__')) return;
  const all = (fn.childForFieldName('parameters')?.namedChildren ?? []).flatMap((p) => param(p) ?? []);
  const isStatic = decorators.has('staticmethod') || decorators.has('classmethod');
  const params = !decorators.has('staticmethod') && RECEIVERS.has(all[0]?.name ?? '') ? all.slice(1) : all;
  const returns = pyType(fn.childForFieldName('return_type'));
  if (decorators.has('property')) {
    owner.fields.push({ name, ...(returns !== undefined && { type: returns }), visibility: visibilityOf(name), isStatic: false });
    return;
  }
  const isConstructor = name === '__init__';
  if (isConstructor) owner.fields.push(...selfFields(fn.childForFieldName('body'), params));
  const method: RawMethod = {
    name,
    params,
    ...(returns !== undefined && { returns }),
    visibility: visibilityOf(name),
    isStatic,
    isAbstract: decorators.has('abstractmethod'),
    ...(isConstructor && { isConstructor }),
  };
  owner.methods.push(method);
}

function readStatement(stmt: Node, owner: RawClass): void {
  const assignment = stmt.namedChildren.find((c) => c.type === 'assignment');
  const left = assignment?.childForFieldName('left');
  if (!assignment || left?.type !== 'identifier') return;
  if (owner.kind === 'enum') {
    owner.values.push(left.text);
    return;
  }
  const type = pyType(assignment.childForFieldName('type'));
  if (owner.fields.some((f) => f.name === left.text)) return;
  owner.fields.push({ name: left.text, ...(type !== undefined && { type }), visibility: visibilityOf(left.text), isStatic: type === undefined });
}

function readDecl(node: Node, file: string): RawClass | undefined {
  const name = node.childForFieldName('name')?.text;
  if (name === undefined) return undefined;
  const bases = (node.childForFieldName('superclasses')?.namedChildren ?? [])
    .filter((b) => b.type === 'identifier' || b.type === 'attribute' || b.type === 'subscript')
    .map(typeName);
  const owner = rawClass(name, bases.some((b) => ENUM_BASES.has(b)) ? 'enum' : bases.some((b) => INTERFACE_BASES.has(b)) ? 'interface' : 'class', file, node);
  owner.isAbstract = bases.some((b) => ABSTRACT_BASES.has(b));
  owner.bases = bases.filter((b) => !ENUM_BASES.has(b) && !INTERFACE_BASES.has(b) && !ABSTRACT_BASES.has(b) && !IGNORED_BASES.has(b));
  for (const stmt of node.childForFieldName('body')?.namedChildren ?? []) {
    if (stmt.type === 'function_definition') readFunction(stmt, new Set(), owner);
    else if (stmt.type === 'decorated_definition') {
      const fn = stmt.childForFieldName('definition');
      if (fn?.type === 'function_definition') readFunction(fn, decoratorNames(stmt), owner);
    } else if (stmt.type === 'expression_statement') readStatement(stmt, owner);
  }
  if (owner.methods.some((m) => m.isAbstract)) owner.isAbstract = owner.kind === 'class';
  return owner;
}

export const readPythonClasses = declReader('python', QUERY, readDecl);
