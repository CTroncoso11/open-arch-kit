import { byText } from '../model.js';
import { closingIndex, splitTop, type ModelReader, type RawColumn, type RawEntity, type RawRelation } from './er-model.js';

interface ForeignKey {
  columns: string[];
  table: string;
  refColumns?: string[];
}

interface Table {
  entity: RawEntity;
  keys: ForeignKey[];
}

const NAME = String.raw`((?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)(?:\s*\.\s*(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+))*)`;
const CREATE = new RegExp(String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}\s*\(`, 'i');
const ALTER = new RegExp(String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${NAME}\s+([\s\S]*)$`, 'i');
const DROP = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\s\S]+?)(?:\s+(?:CASCADE|RESTRICT))?$/i;
const CONSTRAINT_START = /^(?:CONSTRAINT\s+\S+\s+)?(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|EXCLUDE)\b/i;
/** MySQL `KEY idx (a)` / `INDEX (a)`; a column named `key` (`key varchar(10)`) has no space before its parenthesis. */
const INDEX_DEF = /^(?:FULLTEXT\s+|SPATIAL\s+)?(?:INDEX|KEY)\s+(?:(?:`[^`]+`|"[^"]+"|\w+)\s+)?\(/i;
const COLUMN_END = /^(?:CONSTRAINT|NOT|NULL|PRIMARY|UNIQUE|REFERENCES|DEFAULT|CHECK|GENERATED|COLLATE|AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|ON|COMMENT|CHARSET)$/i;
const TOKENS = /\$(\w*)\$[\s\S]*?\$\1\$|'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g;
const RENAME_TABLE = new RegExp(String.raw`^RENAME\s+TO\s+${NAME}$`, 'i');
const REFERENCES = new RegExp(String.raw`REFERENCES\s+${NAME}`, 'i');

/** Comments and string contents removed, so `;` and `CREATE TABLE` inside them are not read. */
const scrub = (sql: string): string => sql.replace(TOKENS, (token) => (token.startsWith('-') || token.startsWith('/') ? ' ' : "''"));

/** `"public"."Users"` → `Users`. */
const tableName = (raw: string): string => unquote(raw.split('.').pop() ?? raw);
const unquote = (raw: string): string => raw.trim().replace(/^["`[]|["`\]]$/g, '');
const keyOf = (name: string): string => name.toLowerCase();
const columnList = (text: string | undefined): string[] => (text ? splitTop(text, ',').map(unquote) : []);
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
    table: tableName(ref[1] ?? ''),
    ...(refColumns.length > 0 && { refColumns }),
  };
}

/** Words of a column definition, with `numeric(14, 2)` kept whole. */
const words = (def: string): string[] => splitTop(def, /\s/);

function readColumn(def: string, table: Table): void {
  const [rawName = '', ...rest] = words(def);
  const name = unquote(rawName);
  const end = rest.findIndex((w) => COLUMN_END.test(w));
  const type = (end < 0 ? rest : rest.slice(0, end)).join(' ').replace(/\s+CHARACTER\s+SET\s+\S+/i, '');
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
  const own = columnList(parenAfter(def, /(?:PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE(?:\s+(?:KEY|INDEX))?)\s*(?:[\w`"]+\s*)?\(/i));
  const columns = table.entity.columns.filter((c) => own.some((o) => keyOf(o) === keyOf(c.name)));
  if (kind === 'PRIMARY KEY') {
    for (const c of columns) {
      c.pk = true;
      delete c.nullable;
    }
  } else if (kind === 'UNIQUE' && columns.length === 1 && columns[0]) columns[0].unique = true;
  else if (kind === 'FOREIGN KEY') {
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
  const type = /^(?:SET\s+DATA\s+)?TYPE\s+(.+?)(?:\s+USING\b.*)?$/i.exec(change)?.[1];
  if (type) col.type = type;
}

function alter(actions: string, table: Table, tables: Map<string, Table>): void {
  for (const action of splitTop(actions, ',')) {
    const add = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i.exec(action)?.[1];
    const drop = /^DROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?("[^"]+"|`[^`]+`|[\w$]+)/i.exec(action)?.[1];
    const renameColumn = /^RENAME\s+(?:COLUMN\s+)?(\S+)\s+TO\s+(\S+)$/i.exec(action);
    const renameTable = RENAME_TABLE.exec(action)?.[1];
    const changed = /^ALTER\s+(?:COLUMN\s+)?(\S+)\s+([\s\S]+)$/i.exec(action);
    if (add) readDefinition(add, table);
    else if (changed) alterColumn(changed[1] ?? '', changed[2] ?? '', table);
    else if (renameTable) {
      const before = keyOf(table.entity.name);
      tables.delete(before);
      table.entity.name = tableName(renameTable);
      tables.set(keyOf(table.entity.name), table);
      for (const fk of [...tables.values()].flatMap((t) => t.keys)) if (keyOf(fk.table) === before) fk.table = table.entity.name;
    } else if (renameColumn) {
      const [, from = '', to = ''] = renameColumn;
      const oldName = unquote(from);
      const newName = unquote(to);
      const col = table.entity.columns.find((c) => keyOf(c.name) === keyOf(oldName));
      if (col) col.name = newName;
      for (const fk of table.keys) fk.columns = fk.columns.map((c) => (keyOf(c) === keyOf(oldName) ? newName : c));
      for (const other of tables.values()) {
        if (other === table) continue;
        for (const fk of other.keys) {
          if (fk.refColumns && keyOf(fk.table) === keyOf(table.entity.name)) {
            fk.refColumns = fk.refColumns.map((c) => (keyOf(c) === keyOf(oldName) ? newName : c));
          }
        }
      }
    } else if (drop && !/^(?:CONSTRAINT|INDEX|KEY|PRIMARY|FOREIGN)$/i.test(drop)) {
      table.entity.columns = table.entity.columns.filter((c) => keyOf(c.name) !== keyOf(unquote(drop)));
      table.keys = table.keys.filter((fk) => !fk.columns.some((c) => keyOf(c) === keyOf(unquote(drop))));
    }
  }
}

function statement(sql: string, file: string, tables: Map<string, Table>): void {
  const create = CREATE.exec(sql);
  if (create) {
    const name = tableName(create[1] ?? '');
    const open = create[0].length - 1;
    const table: Table = { entity: { name, file, columns: [] }, keys: [] };
    for (const def of splitTop(sql.slice(open + 1, closingIndex(sql, open) - 1), ',')) readDefinition(def, table);
    tables.set(keyOf(name), table);
    return;
  }
  const altered = ALTER.exec(sql);
  const table = altered ? tables.get(keyOf(tableName(altered[1] ?? ''))) : undefined;
  if (altered && table) return alter(altered[2] ?? '', table, tables);
  const dropped = DROP.exec(sql)?.[1];
  for (const name of dropped ? splitTop(dropped, ',') : []) tables.delete(keyOf(tableName(name)));
}

function relationOf(table: Table, fk: ForeignKey, tables: Map<string, Table>): RawRelation | undefined {
  const target = tables.get(keyOf(fk.table));
  if (!target) return undefined;
  const cols = table.entity.columns.filter((c) => fk.columns.some((f) => keyOf(f) === keyOf(c.name)));
  const pk = table.entity.columns.filter((c) => c.pk);
  const samePk = pk.length > 0 && pk.length === cols.length && cols.every((c) => c.pk);
  const oneToOne = samePk || (cols.length === 1 && cols[0]?.unique === true);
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
  for (const file of sqlFiles) for (const sql of scrub(file.content).split(';')) statement(sql.trim(), file.path, tables);
  if (tables.size === 0) return undefined;
  const all = [...tables.values()];
  return {
    source: 'sql',
    entities: all.map((t) => t.entity),
    relations: all.flatMap((t) => t.keys.flatMap((fk) => relationOf(t, fk, tables) ?? [])),
  };
};
