import type { Node } from 'web-tree-sitter';
import { isProductionSource } from '../walk.js';
import { toPosix } from '../model.js';
import { typeName } from './class-model.js';
import { withMatches } from './engine.js';
import { ensureColumns, type DataModelSource, type ModelReader, type RawColumn, type RawEntity, type RawRelation } from './er-model.js';

type OrmSource = Extract<DataModelSource, 'typeorm' | 'mikro-orm' | 'sequelize'>;

interface Decorator {
  name: string;
  /** Body of the first arrow argument: `() => User` → `User`. */
  target?: string;
  /** A second arrow argument: the inverse side of a relation (`(u) => u.posts`). */
  inverse: boolean;
  /** Plain arguments as text, strings unquoted: `'text'`, `true`, `DataType.STRING` → `STRING`. */
  args: string[];
  /** Keys of an object argument, values as text (strings unquoted, arrows reduced to their body). */
  options: Map<string, string>;
}

interface OrmProperty {
  name: string;
  type?: string;
  optional: boolean;
  decorators: Decorator[];
}

interface OrmClass {
  name: string;
  file: string;
  source: OrmSource;
  base?: string;
  entity: boolean;
  properties: OrmProperty[];
}

const SOURCES: [RegExp, OrmSource][] = [
  [/from\s+['"]@mikro-orm\//, 'mikro-orm'],
  [/from\s+['"]typeorm['"]/, 'typeorm'],
  [/from\s+['"]sequelize-typescript['"]/, 'sequelize'],
];
const QUERY = '[(class_declaration) (abstract_class_declaration)] @decl';
const ENTITY = new Set(['Entity', 'Table']);
const PRIMARY = new Set(['PrimaryColumn', 'PrimaryGeneratedColumn', 'ObjectIdColumn', 'PrimaryKey']);
const COLUMN = new Set([
  ...PRIMARY,
  'Column', 'CreateDateColumn', 'UpdateDateColumn', 'DeleteDateColumn', 'VersionColumn',
  'SerializedPrimaryKey', 'Property', 'Enum', 'CreatedAt', 'UpdatedAt', 'DeletedAt', 'ForeignKey',
]);
const TO_ONE = new Set(['ManyToOne', 'BelongsTo']);
const MANY = new Set(['ManyToMany', 'BelongsToMany']);
const WRAPPER = /^(?:Ref|Reference|IdentifiedReference|Collection|Promise|Relation|Rel|Loaded|Opt|Hidden|Array)<([\s\S]+)>$/;

/** `Ref<User> | null`, `Collection<Tag>`, `Post[]` → `User`, `Tag`, `Post`. */
function unwrapType(text: string): string {
  let t = text.replace(/\s*\|\s*(?:null|undefined)\b/g, '').trim();
  for (let m = WRAPPER.exec(t); m; m = WRAPPER.exec(t)) t = (m[1] ?? '').trim();
  return t.replace(/(?:\[\])+$/, '');
}

const unquote = (node: Node): string => (node.type === 'string' || node.type === 'template_string' ? node.text.slice(1, -1) : node.text);
const arrowBody = (node: Node): string | undefined => (node.type === 'arrow_function' ? node.childForFieldName('body')?.text.replace(/^\[|\]$/g, '') : undefined);
const valueText = (node: Node): string => arrowBody(node) ?? (node.type === 'member_expression' ? (node.childForFieldName('property')?.text ?? node.text) : unquote(node));

function decoratorOf(node: Node): Decorator {
  const expr = node.namedChildren[0];
  const call = expr?.type === 'call_expression' ? expr : undefined;
  const fn = call?.childForFieldName('function') ?? expr;
  const name = fn?.text.split('.').pop() ?? '';
  const args = call?.childForFieldName('arguments')?.namedChildren ?? [];
  const arrows = args.filter((a) => a.type === 'arrow_function');
  const options = new Map<string, string>();
  for (const pair of args.filter((a) => a.type === 'object').flatMap((o) => o.namedChildren.filter((p) => p.type === 'pair'))) {
    const key = pair.childForFieldName('key');
    const value = pair.childForFieldName('value');
    if (key && value) options.set(unquote(key), valueText(value));
  }
  const target = arrows[0] ? arrowBody(arrows[0]) : undefined;
  return {
    name,
    ...(target !== undefined && { target: unwrapType(target) }),
    inverse: arrows.length > 1,
    args: args.filter((a) => a.type !== 'object' && a.type !== 'arrow_function').map(valueText),
    options,
  };
}

const decoratorsOf = (node: Node | null): Decorator[] => (node?.namedChildren ?? []).filter((c) => c.type === 'decorator').map(decoratorOf);

function propertyOf(node: Node): OrmProperty | undefined {
  const name = node.childForFieldName('name')?.text;
  const decorators = decoratorsOf(node);
  if (name === undefined || decorators.length === 0) return undefined;
  const annotation = node.childForFieldName('type')?.text.replace(/^:\s*/, '');
  return { name, ...(annotation !== undefined && { type: unwrapType(annotation) }), optional: node.children.some((c) => c.type === '?'), decorators };
}

function classOf(node: Node, file: string, source: OrmSource): OrmClass | undefined {
  const name = node.childForFieldName('name')?.text;
  if (name === undefined) return undefined;
  const own = [...decoratorsOf(node), ...(node.parent?.type === 'export_statement' ? decoratorsOf(node.parent) : [])];
  const entity = own.find((d) => ENTITY.has(d.name));
  const extendsClause = node.namedChildren.find((c) => c.type === 'class_heritage')?.namedChildren.find((c) => c.type === 'extends_clause');
  const base = extendsClause?.childForFieldName('value');
  const properties = (node.childForFieldName('body')?.namedChildren ?? []).filter((m) => m.type === 'public_field_definition').flatMap((m) => propertyOf(m) ?? []);
  return {
    name,
    file,
    source,
    ...(base && { base: typeName(base) }),
    entity: entity !== undefined && entity.options.get('abstract') !== 'true',
    properties,
  };
}

async function readFileClasses(path: string, text: string): Promise<OrmClass[]> {
  const source = SOURCES.find(([re]) => re.test(text))?.[1];
  if (!source) return [];
  const grammar = path.endsWith('.tsx') ? 'tsx' : 'typescript';
  const found = await withMatches(grammar, text, QUERY, (matches) => matches.flatMap((m) => (m.captures[0] ? (classOf(m.captures[0].node, path, source) ?? []) : [])));
  return found ?? [];
}

const has = (p: OrmProperty, names: Set<string>): Decorator | undefined => p.decorators.find((d) => names.has(d.name));
const named = (p: OrmProperty, name: string): Decorator | undefined => p.decorators.find((d) => d.name === name);

function isNullable(p: OrmProperty, source: OrmSource, pk: boolean): boolean {
  if (pk) return false;
  const opts = p.decorators.map((d) => d.options.get('nullable') ?? d.options.get('allowNull')).find((v) => v !== undefined);
  if (opts !== undefined) return opts === 'true';
  const allowNull = named(p, 'AllowNull');
  if (allowNull) return allowNull.args[0] !== 'false';
  if (source === 'sequelize') return true;
  return source === 'mikro-orm' && p.optional;
}

function columnOf(p: OrmProperty, source: OrmSource): RawColumn {
  const pk = has(p, PRIMARY) !== undefined;
  const typed = p.decorators.map((d) => d.options.get('type') ?? d.options.get('columnType') ?? d.options.get('items') ?? (COLUMN.has(d.name) && d.name !== 'ForeignKey' ? (d.target ?? d.args[0]) : undefined)).find((t) => t !== undefined);
  const type = typed ?? p.type;
  return {
    name: p.name,
    ...(type !== undefined && { type }),
    ...(pk && { pk: true }),
    ...((named(p, 'Unique') !== undefined || p.decorators.some((d) => d.options.get('unique') === 'true')) && { unique: true }),
    ...(isNullable(p, source, pk) && { nullable: true }),
  };
}

/** The class's own properties after those of its parents (`extends BaseEntity`). */
function propertiesOf(c: OrmClass, byName: Map<string, OrmClass>, seen = new Set<string>()): OrmProperty[] {
  const parent = c.base !== undefined && !seen.has(c.base) ? byName.get(c.base) : undefined;
  seen.add(c.name);
  return [...(parent ? propertiesOf(parent, byName, seen) : []), ...c.properties];
}

function targetOf(p: OrmProperty, d: Decorator): string | undefined {
  return d.target ?? d.options.get('entity') ?? (d.name === 'BelongsTo' ? undefined : d.args[0]) ?? p.type;
}

/** A to-one side holds the key: TypeORM `@JoinColumn`, MikroORM `owner`/`inversedBy` or no inverse side, `@BelongsTo`. */
function ownsKey(p: OrmProperty, d: Decorator, source: OrmSource): boolean {
  if (TO_ONE.has(d.name)) return true;
  if (named(p, 'JoinColumn') || d.options.get('owner') === 'true' || d.options.has('inversedBy')) return true;
  return source === 'mikro-orm' && !d.inverse && !d.options.has('mappedBy');
}

function joinColumn(p: OrmProperty, d: Decorator): string | undefined {
  return named(p, 'JoinColumn')?.options.get('name') ?? d.options.get('joinColumn') ?? d.options.get('fieldName') ?? d.options.get('foreignKey') ?? (d.name === 'BelongsTo' ? d.args[0] : undefined);
}

/** sequelize-typescript `@ForeignKey(() => User) @Column userId`. */
function foreignKeys(c: OrmClass, entity: RawEntity, props: OrmProperty[], entities: Set<string>): RawRelation[] {
  return props.flatMap((p): RawRelation[] => {
    const to = named(p, 'ForeignKey')?.target;
    if (to === undefined || !entities.has(to)) return [];
    return [{ from: c.name, to, kind: 'many-to-one', columns: [p.name], optional: entity.columns.find((x) => x.name === p.name)?.nullable === true, label: p.name }];
  });
}

function relationsOf(c: OrmClass, entity: RawEntity, props: OrmProperty[], entities: Set<string>): RawRelation[] {
  const out = foreignKeys(c, entity, props, entities);
  for (const p of props) {
    const d = p.decorators.find((x) => TO_ONE.has(x.name) || MANY.has(x.name) || x.name === 'OneToOne');
    const to = d ? targetOf(p, d) : undefined;
    if (!d || to === undefined || !entities.has(to)) continue;
    if (MANY.has(d.name)) {
      out.push({ from: c.name, to, kind: 'many-to-many', columns: [], optional: true, label: p.name });
      continue;
    }
    if (!ownsKey(p, d, c.source) || (d.name === 'BelongsTo' && out.some((r) => r.to === to && r.kind === 'many-to-one'))) continue;
    const name = joinColumn(p, d) ?? p.name;
    const optional = c.source === 'typeorm' ? d.options.get('nullable') !== 'false' : isNullable(p, c.source, false);
    ensureColumns(entity, [{ name, type: to, ...(optional && { nullable: true }) }]);
    out.push({ from: c.name, to, kind: d.name === 'OneToOne' ? 'one-to-one' : 'many-to-one', columns: [name], optional, label: p.name });
  }
  return out;
}

/** `@HasOne(() => Profile)` on a parent makes the `Profile` key to it one-to-one. */
function applyHasOne(classes: OrmClass[], relations: RawRelation[]): void {
  for (const c of classes) {
    for (const p of c.properties) {
      const target = named(p, 'HasOne')?.target;
      for (const r of relations) if (r.from === target && r.to === c.name && r.kind === 'many-to-one') r.kind = 'one-to-one';
    }
  }
}

const mostUsed = (sources: OrmSource[]): OrmSource | undefined => {
  const count = new Map<OrmSource, number>();
  for (const s of sources) count.set(s, (count.get(s) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** TypeORM, MikroORM and sequelize-typescript entities: decorated classes, their columns and relations. */
export const readOrmModel: ModelReader = async (files) => {
  const classes: OrmClass[] = [];
  for (const file of files) {
    const path = toPosix(file.path);
    if (/\.[cm]?tsx?$/.test(path) && isProductionSource(path)) classes.push(...(await readFileClasses(path, file.content)));
  }
  const entityClasses = classes.filter((c) => c.entity);
  const source = mostUsed(entityClasses.map((c) => c.source));
  if (!source) return undefined;
  const byName = new Map(classes.map((c) => [c.name, c]));
  const names = new Set(entityClasses.map((c) => c.name));
  const relations: RawRelation[] = [];
  const entities = entityClasses.map((c): RawEntity => {
    const props = propertiesOf(c, byName);
    const entity: RawEntity = { name: c.name, file: c.file, columns: props.filter((p) => has(p, COLUMN)).map((p) => columnOf(p, c.source)) };
    relations.push(...relationsOf(c, entity, props, names));
    return entity;
  });
  applyHasOne(entityClasses, relations);
  return { source, entities, relations };
};
