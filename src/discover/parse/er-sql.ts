import { byText } from '../model.js';
import { onlyNotNull } from '../db/not-null-filter.js';
import { sameNameIgnoringCase } from '../db/rows.js';
import { closingIndex as closingAt, splitTop as splitAt, type ModelReader, type RawColumn, type RawEntity, type RawRelation } from './er-model.js';

interface ForeignKey {
  columns: string[];
  table: string;
  refColumns?: string[];
}

interface UniqueIndex {
  columns: string[];
  /** It leaves out the rows where one of the columns is empty. */
  whenSet: boolean;
}

interface Table {
  /** Empty for the schema that names without one stand for. */
  schema: string;
  entity: RawEntity;
  keys: ForeignKey[];
  uniqueIndexes: Map<string, UniqueIndex>;
}

/** A name in brackets has 128 letters at most, so one that never closes is not looked for through the whole file. */
const ONE = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]{1,128}\]|[\p{L}\p{N}_$]+)`;
const NAME = String.raw`(${ONE}(?:\s*\.\s*${ONE})*)`;
const CREATE = new RegExp(String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s*\(`, 'iu');
const ALTER = new RegExp(String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${NAME}\s+([\s\S]*)$`, 'iu');
const UNIQUE_INDEX = new RegExp(
  String.raw`^CREATE\s+UNIQUE\s+(?:(?:NON)?CLUSTERED\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:(?!ON\s)${NAME}\s+)?ON\s+(?:ONLY\s+)?${NAME}\s*(?:USING\s+\w+\s*)?\(`,
  'iu',
);
const DROP_INDEX = new RegExp(String.raw`^DROP\s+INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?([\s\S]+?)(?:\sON\s${NAME}[\s\S]*)?(?:\s(?:CASCADE|RESTRICT))?$`, 'iu');
const DROP = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\s\S]+?)(?:\s(?:CASCADE|RESTRICT))?$/i;
const CONSTRAINT_START = new RegExp(String.raw`^(?:CONSTRAINT\s+(?:${ONE}|\S+)\s+)?(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|EXCLUDE)\b`, 'iu');
/** MySQL `KEY idx (a)` / `INDEX (a)`; a column named `key` (`key varchar(10)`) has no space before its parenthesis. */
const INDEX_DEF = new RegExp(String.raw`^(?:FULLTEXT\s+|SPATIAL\s+)?(?:INDEX|KEY)\s+(?:${ONE}\s+)?\(`, 'iu');
const OWN_COLUMNS = new RegExp(String.raw`\b(?:PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE(?:\s+(?:KEY|INDEX))?)\s*(?:${ONE}\s*)?\(`, 'iu');
const UNIQUE_NAME = new RegExp(String.raw`^(?:CONSTRAINT\s+(${ONE})\s+)?UNIQUE(?:\s+(?:KEY|INDEX))?\s*(?!(?:NON)?CLUSTERED\b)(${ONE})?`, 'iu');
const DROP_KEY = new RegExp(String.raw`^DROP\s+(?:INDEX|KEY|CONSTRAINT)\s+(?:IF\s+EXISTS\s+)?(${ONE})`, 'iu');
const COLUMN_END = /^(?:CONSTRAINT|NOT|NULL|PRIMARY|UNIQUE|REFERENCES|DEFAULT|CHECK|GENERATED|COLLATE|AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|ON|COMMENT|CHARSET)(?:\(.*)?$/is;
/**
 * Quoted names go first and stay as they are: an apostrophe in one opens no string. A bracket after a word, or after
 * another bracket, is of an array and not of a name. Blanks and comments are taken as one.
 */
const TOKENS = /("(?:[^"]|"")*"|`[^`]*`|(?<![\p{L}\p{N}_$[]|\bARRAY\s{1,9})\[[\p{L}_][^\]\n]{0,127}\])|\$(\w*)\$[\s\S]*?\$\2\$|'(?:[^']|'')*'|(?:\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))+/giu;
/** `GO` alone on a line ends a batch of SQL Server. */
const STATEMENT_END = /;|^[ \t]*GO(?:[ \t]+\d+)?[ \t]*\r?$/im;
const RENAME_TABLE = new RegExp(String.raw`^RENAME\s+TO\s+${NAME}$`, 'iu');
const REFERENCES = new RegExp(String.raw`REFERENCES\s+${NAME}`, 'iu');

/**
 * Comments and string contents removed, so `;` and `CREATE TABLE` inside them are not read. Between two words only one
 * blank is left, which keeps the expressions of this file from going back over a long row of them.
 */
const scrub = (sql: string): string =>
  sql.replace(TOKENS, (token, name: string | undefined) => (name !== undefined ? name : /^['$]/.test(token) ? "''" : token.includes('\n') ? '\n' : ' '));

// The strings are already empty, and an apostrophe left is part of a name.
const splitTop = (text: string, separator: string | RegExp): string[] => splitAt(text, separator, '"`');
const closingIndex = (text: string, open: number): number => closingAt(text, open, '"`');

const PARTS = new RegExp(ONE, 'gu');
/** The schemas that names without one stand for. */
const PLAIN_SCHEMAS = new Set(['public', 'dbo']);
const unquote = (raw: string): string => raw.trim().replace(/^["`[]|["`\]]$/g, '');
const keyOf = (name: string): string => name.toLowerCase();
/** `"public"."Users"` → `Users`, and the schema when it says something. */
const placeOf = (raw: string): { schema: string; name: string } => {
  const parts = (raw.match(PARTS) ?? [raw]).map(unquote);
  const schema = parts.at(-2) ?? '';
  return { schema: PLAIN_SCHEMAS.has(keyOf(schema)) ? '' : schema, name: parts.at(-1) ?? raw };
};
const tableKey = ({ schema, name }: { schema: string; name: string }): string => `${keyOf(schema)}\u0000${keyOf(name)}`;

const isPlain = (raw: string): boolean => (raw.match(PARTS)?.length ?? 1) < 2;
const sameName = (raw: string, tables: ReadonlyMap<string, Table>): Table[] => {
  const name = keyOf(placeOf(raw).name);
  return [...tables.values()].filter((table) => keyOf(table.entity.name) === name);
};

/**
 * The table that `raw` names: the one in that place, for a name without a schema the one next to the table that says it
 * (`besides` is its schema), or the only one with that name.
 */
function tableAt(raw: string, tables: ReadonlyMap<string, Table>, besides?: string): Table | undefined {
  const place = placeOf(raw);
  const exact = tables.get(tableKey(place)) ?? (besides !== undefined && isPlain(raw) ? tables.get(tableKey({ schema: besides, name: place.name })) : undefined);
  if (exact) return exact;
  const same = sameName(raw, tables);
  return same.length === 1 ? same[0] : undefined;
}

/** The columns of a key, without their order or the length MySQL indexes. */
const columnList = (text: string | undefined): string[] =>
  text ? splitTop(text, ',').map((item) => unquote(item.replace(/\s(?:ASC|DESC)$/i, '').replace(/\s?\(\d+\)$/, ''))) : [];
const parenAfter = (text: string, re: RegExp): string | undefined => {
  const m = re.exec(text);
  if (!m) return undefined;
  const open = text.indexOf('(', m.index + m[0].length - 1);
  return open < 0 ? undefined : text.slice(open + 1, closingIndex(text, open) - 1);
};

function foreignKey(def: string, own: string[]): ForeignKey | undefined {
  const ref = REFERENCES.exec(def);
  if (!ref) return undefined;
  const after = def.slice(ref.index + ref[0].length);
  const refColumns = columnList(/^\s*\(([^)]*)\)/.exec(after)?.[1]);
  return {
    columns: own,
    table: ref[1] ?? '',
    ...(refColumns.length > 0 && { refColumns }),
  };
}

/** Words of a column definition, with `numeric(14, 2)` kept whole. */
const words = (def: string): string[] => splitTop(def, /\s/);

function readColumn(def: string, table: Table): void {
  const [rawName = '', ...rest] = words(def);
  const name = unquote(rawName);
  const end = rest.findIndex((w) => COLUMN_END.test(w));
  const type = (end < 0 ? rest : rest.slice(0, end)).join(' ').replace(/\sCHARACTER\sSET\s\S+/i, '').replace(/\[([\p{L}_][^\]]{0,127})\]/gu, '$1');
  const tail = (end < 0 ? [] : rest.slice(end)).join(' ');
  const pk = /\bPRIMARY\s+KEY\b/i.test(tail);
  const column: RawColumn = {
    name,
    ...(type && { type }),
    ...(pk && { pk: true }),
    ...(/\bUNIQUE\b/i.test(tail) && { unique: true }),
    ...(!pk && !/\bNOT\s+NULL\b/i.test(tail) && { nullable: true }),
  };
  table.entity.columns = [...table.entity.columns.filter((c) => keyOf(c.name) !== keyOf(name)), column];
  const fk = foreignKey(tail, [name]);
  if (fk) table.keys.push(fk);
}

function readConstraint(def: string, table: Table): void {
  const kind = CONSTRAINT_START.exec(def)?.[1]?.toUpperCase().replace(/\s+/, ' ');
  const own = columnList(parenAfter(def, OWN_COLUMNS));
  const columns = table.entity.columns.filter((c) => own.some((o) => keyOf(o) === keyOf(c.name)));
  if (kind === 'PRIMARY KEY') {
    for (const c of columns) {
      c.pk = true;
      delete c.nullable;
    }
  } else if (kind === 'UNIQUE') {
    const names = UNIQUE_NAME.exec(def);
    const name = names?.[1] ?? names?.[2];
    if (name !== undefined) table.uniqueIndexes.set(keyOf(unquote(name)), { columns: own, whenSet: false });
    else if (columns.length === 1 && columns[0]) columns[0].unique = true;
  } else if (kind === 'FOREIGN KEY') {
    const fk = foreignKey(def, own);
    if (fk) table.keys.push(fk);
  }
}

function readDefinition(def: string, table: Table): void {
  if (CONSTRAINT_START.test(def)) readConstraint(def, table);
  else if (!INDEX_DEF.test(def)) readColumn(def, table);
}

function alterColumn(name: string, change: string, table: Table): void {
  const col = table.entity.columns.find((c) => keyOf(c.name) === keyOf(unquote(name)));
  if (!col) return;
  if (/^SET\s+NOT\s+NULL/i.test(change)) delete col.nullable;
  else if (/^DROP\s+NOT\s+NULL/i.test(change) && !col.pk) col.nullable = true;
  const type = /^(?:SET\s+DATA\s+)?TYPE\s+(.+?)(?:\sUSING\b.*)?$/i.exec(change)?.[1];
  if (type) col.type = type;
}

const quotedName = (table: Table): string => [table.schema, table.entity.name].filter(Boolean).map((part) => `"${part}"`).join('.');

function createUniqueIndex(sql: string, tables: ReadonlyMap<string, Table>): boolean {
  const match = UNIQUE_INDEX.exec(sql);
  const table = match ? tableAt(match[2] ?? '', tables) : undefined;
  if (!match || !table) return match !== null;
  const open = match[0].length - 1;
  const close = closingIndex(sql, open);
  const columns = columnList(sql.slice(open + 1, close - 1));
  const where = /\bWHERE\b([\s\S]+)$/i.exec(sql.slice(close))?.[1];
  const whenSet = where !== undefined && onlyNotNull(where, columns, sameNameIgnoringCase);
  if (where === undefined || whenSet) table.uniqueIndexes.set(keyOf(match[1] ? placeOf(match[1]).name : columns.join('_')), { columns, whenSet });
  return true;
}

/** A unique column without a name for its key has the one that its engine gives it. */
function dropUnique(name: string, table: Table): void {
  table.uniqueIndexes.delete(name);
  for (const column of table.entity.columns) {
    if (column.unique && [column.name, `${table.entity.name}_${column.name}_key`].some((given) => keyOf(given) === name)) delete column.unique;
  }
}

function dropIndexes(sql: string, tables: ReadonlyMap<string, Table>): boolean {
  const match = DROP_INDEX.exec(sql);
  if (!match) return false;
  const owner = match[2] ? tableAt(match[2], tables) : undefined;
  for (const raw of splitTop(match[1] ?? '', ',')) {
    const name = keyOf(placeOf(raw).name);
    for (const table of owner ? [owner] : tables.values()) table.uniqueIndexes.delete(name);
  }
  return true;
}

/** The unique indexes that are left once every file is read say what a unique column says. */
function applyUniqueIndexes(table: Table): void {
  for (const { columns, whenSet } of table.uniqueIndexes.values()) {
    const [only] = columns;
    const column = columns.length === 1 && !whenSet ? table.entity.columns.find((c) => keyOf(c.name) === keyOf(only ?? '')) : undefined;
    if (column) column.unique = true;
  }
}

function alter(actions: string, table: Table, tables: Map<string, Table>): void {
  for (const action of splitTop(actions.replace(/^WITH\s+(?:NO)?CHECK\s+(?=ADD\b)/i, ''), ',')) {
    const add = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i.exec(action)?.[1];
    const drop = /^DROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?("[^"]+"|`[^`]+`|\[[^\]]+\]|[\w$]+)/i.exec(action)?.[1];
    const dropKey = DROP_KEY.exec(action)?.[1];
    const renameColumn = /^RENAME\s+(?:COLUMN\s+)?(\S+)\s+TO\s+(\S+)$/i.exec(action);
    const renameTable = RENAME_TABLE.exec(action)?.[1];
    const changed = /^ALTER\s+(?:COLUMN\s+)?(\S+)\s+([\s\S]+)$/i.exec(action);
    if (add) readDefinition(add, table);
    else if (dropKey) dropUnique(keyOf(unquote(dropKey)), table);
    else if (changed) alterColumn(changed[1] ?? '', changed[2] ?? '', table);
    else if (renameTable) {
      const pointing = [...tables.values()].flatMap((t) => t.keys.filter((fk) => tableAt(fk.table, tables, t.schema) === table));
      tables.delete(tableKey({ schema: table.schema, name: table.entity.name }));
      const { schema, name } = placeOf(renameTable);
      if (schema !== '') table.schema = schema;
      table.entity.name = name;
      tables.set(tableKey({ schema: table.schema, name }), table);
      for (const fk of pointing) fk.table = quotedName(table);
    } else if (renameColumn) {
      const [, from = '', to = ''] = renameColumn;
      const oldName = unquote(from);
      const newName = unquote(to);
      const col = table.entity.columns.find((c) => keyOf(c.name) === keyOf(oldName));
      if (col) col.name = newName;
      for (const index of table.uniqueIndexes.values()) index.columns = index.columns.map((c) => (keyOf(c) === keyOf(oldName) ? newName : c));
      for (const fk of table.keys) fk.columns = fk.columns.map((c) => (keyOf(c) === keyOf(oldName) ? newName : c));
      for (const other of tables.values()) {
        if (other === table) continue;
        for (const fk of other.keys) {
          if (fk.refColumns && tableAt(fk.table, tables, other.schema) === table) {
            fk.refColumns = fk.refColumns.map((c) => (keyOf(c) === keyOf(oldName) ? newName : c));
          }
        }
      }
    } else if (drop && !/^(?:CONSTRAINT|INDEX|KEY|PRIMARY|FOREIGN)$/i.test(drop)) {
      table.entity.columns = table.entity.columns.filter((c) => keyOf(c.name) !== keyOf(unquote(drop)));
      table.keys = table.keys.filter((fk) => !fk.columns.some((c) => keyOf(c) === keyOf(unquote(drop))));
      for (const [name, index] of table.uniqueIndexes) if (index.columns.some((c) => keyOf(c) === keyOf(unquote(drop)))) table.uniqueIndexes.delete(name);
    }
  }
}

function statement(sql: string, file: string, tables: Map<string, Table>): void {
  const create = CREATE.exec(sql);
  if (create) {
    const { schema, name } = placeOf(create[1] ?? '');
    const open = create[0].length - 1;
    const table: Table = { schema, entity: { name, file, columns: [] }, keys: [], uniqueIndexes: new Map() };
    for (const def of splitTop(sql.slice(open + 1, closingIndex(sql, open) - 1), ',')) readDefinition(def, table);
    tables.set(tableKey({ schema, name }), table);
    return;
  }
  const altered = ALTER.exec(sql);
  const table = altered ? tableAt(altered[1] ?? '', tables) : undefined;
  if (altered && table) return alter(altered[2] ?? '', table, tables);
  if (createUniqueIndex(sql, tables) || dropIndexes(sql, tables)) return;
  const dropped = DROP.exec(sql)?.[1];
  for (const name of dropped ? splitTop(dropped, ',') : []) {
    const gone = tableAt(name, tables);
    if (gone) tables.delete(tableKey({ schema: gone.schema, name: gone.entity.name }));
  }
}

function relationOf(table: Table, fk: ForeignKey, target: Table): RawRelation {
  const cols = table.entity.columns.filter((c) => fk.columns.some((f) => keyOf(f) === keyOf(c.name)));
  const pk = table.entity.columns.filter((c) => c.pk);
  const samePk = pk.length > 0 && pk.length === cols.length && cols.every((c) => c.pk);
  const indexed = [...table.uniqueIndexes.values()].some((index) => index.columns.every((name) => cols.some((c) => keyOf(c.name) === keyOf(name))));
  const oneToOne = samePk || indexed || (cols.length === 1 && cols[0]?.unique === true);
  return {
    from: table.entity.name,
    to: target.entity.name,
    kind: oneToOne ? 'one-to-one' : 'many-to-one',
    columns: cols.map((c) => c.name),
    ...(fk.refColumns !== undefined && { refColumns: [...fk.refColumns] }),
    optional: cols.some((c) => c.nullable),
  };
}

/** Down and rollback scripts undo the others; they are not read. */
const isDown = (path: string): boolean => /(?:^|[/._-])(?:down|rollback|undo)(?:[._-][^/]*)?\.sql$/i.test(path);

/** Tables of `.sql` files run in path order (migrations): CREATE / ALTER / DROP TABLE and their keys. */
export const readSqlModel: ModelReader = async (files) => {
  const tables = new Map<string, Table>();
  const sqlFiles = files.filter((f) => f.path.toLowerCase().endsWith('.sql') && !isDown(f.path)).sort((a, b) => byText(a.path, b.path));
  for (const file of sqlFiles) for (const sql of scrub(file.content).split(STATEMENT_END)) statement(sql.trim(), file.path, tables);
  if (tables.size === 0) return undefined;
  const all = [...tables.values()];
  for (const table of all) applyUniqueIndexes(table);
  const links = all.flatMap((t) => t.keys.map((fk) => ({ table: t, fk, target: tableAt(fk.table, tables, t.schema) })));
  const unclear = links.flatMap(({ table, fk, target }) =>
    target === undefined && sameName(fk.table, tables).length > 1 ? [`${[table.schema, table.entity.name].filter(Boolean).join('.')} → ${(fk.table.match(PARTS) ?? []).map(unquote).join('.')}`] : [],
  );
  const count = new Map<string, number>();
  for (const { entity } of all) count.set(keyOf(entity.name), (count.get(keyOf(entity.name)) ?? 0) + 1);
  for (const { entity, schema } of all) if (schema !== '' && (count.get(keyOf(entity.name)) ?? 0) > 1) entity.name = `${schema}.${entity.name}`;
  return {
    source: 'sql',
    entities: all.map((t) => t.entity),
    relations: links.flatMap(({ table, fk, target }) => (target ? relationOf(table, fk, target) : [])),
    ...(unclear.length > 0 && { unclear }),
  };
};
