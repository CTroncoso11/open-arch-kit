import type { CatalogUse, UseAccess } from './catalog.js';

export interface KnownObject {
  schema: string;
  name: string;
  /** Tables and views are read or written; routines are called. */
  kind: 'table' | 'routine';
  /** A routine that only CALL runs, so parentheses after its name do not. */
  procedure?: boolean;
}

export interface UsesOptions {
  /** Schema of an unqualified name, or the schemas to look it up in, in order. */
  defaultSchema: string | readonly string[];
  caseSensitive?: boolean;
  /**
   * `#` starts a comment and a backslash escapes a quote. Routines run only by CALL or with parentheses, `caseSensitive`
   * holds for unquoted names too, and an UPDATE may change several tables.
   */
  mysql?: boolean;
  /** `INTO` names a variable unless it follows INSERT or MERGE. */
  plpgsql?: boolean;
  /** `[` quotes a name also right after a word, for engines without arrays. */
  brackets?: boolean;
  /**
   * T-SQL, run in this database: a name may carry a database, a name written exactly wins over one that differs in
   * case, and a common table expression can be written through.
   */
  database?: string;
}

export interface SqlToken {
  /** Without the quotes, for quoted names and strings. */
  text: string;
  kind: 'word' | 'quoted' | 'string' | 'symbol';
  start: number;
  end: number;
}

/** The keyword or symbol of a token in lower case; empty for names in quotes, strings and past the end. */
export const wordOf = (token: SqlToken | undefined): string =>
  token && (token.kind === 'word' || token.kind === 'symbol') ? token.text.toLowerCase() : '';

interface TokenOptions {
  mysql?: boolean;
  /** `[` always opens a quoted name, also right after a word, where other engines index an array. */
  brackets?: boolean;
}

const WORD = /[\p{L}\p{N}_$@#]/u;
const DOLLAR_QUOTE = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;
const CLOSING: Readonly<Record<string, string>> = { '"': '"', '`': '`', '[': ']' };
const READS = new Set(['from', 'join', 'using', 'apply', 'straight_join']);
const OPENS_LIST = new Set(['from', 'join', 'apply', 'straight_join']);
const FROM_FUNCTIONS = new Set(['extract', 'substring', 'trim', 'overlay']);
const CLEARS = new Set(['where', 'select', 'set', 'values', 'group', 'order', 'on', 'having', 'returning', ';']);
const MODIFIERS = new Set(['only', 'ignore', 'low_priority', 'high_priority', 'delayed', 'quick']);
const NOT_A_VERB_AFTER = new Set(['on', 'for', 'key', 'after', 'before', 'of', 'or', ',']);
const INSERTS = new Set(['insert', 'merge', 'replace', 'ignore', 'low_priority', 'high_priority', 'delayed']);
/** What follows the name of an option being given a value, as in `RAISE ... USING message = ...`. */
const ASSIGNS = new Set(['=', ':']);
const ENDS_VALUE = new Set([',', 'where', 'order', 'limit', ';']);
const EXECUTES = new Set(['exec', 'execute']);
const FETCH_ENDS = new Set([';', 'select', 'insert', 'update', 'delete', 'row', 'rows']);
const NOT_AN_ALIAS = new Set([
  ...READS, ...CLEARS, 'inner', 'left', 'right', 'full', 'cross', 'outer', 'natural', 'when', 'union', 'except', 'intersect', 'limit', 'window', 'for',
]);

function skipBlockComment(sql: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < sql.length) {
    if (sql.startsWith('/*', i)) {
      depth++;
      i += 2;
    } else if (sql.startsWith('*/', i)) {
      i += 2;
      if (--depth === 0) return i;
    } else i++;
  }
  return sql.length;
}

/** The text between the quote at `start` and its closing one; a doubled quote stands for itself. */
function quotedAt(sql: string, start: number, close: string, backslash: boolean): { text: string; end: number } {
  let text = '';
  let i = start + 1;
  while (i < sql.length) {
    if (backslash && sql[i] === '\\') {
      text += sql.slice(i, i + 2);
      i += 2;
    } else if (sql[i] !== close) text += sql[i++];
    else if (sql[i + 1] === close) {
      text += close;
      i += 2;
    } else return { text, end: i + 1 };
  }
  return { text, end: sql.length };
}

/** Words, quoted names, strings and symbols of `sql`, without comments. A body quoted with dollars is read as SQL. */
export function tokensOf(sql: string, options: TokenOptions = {}): SqlToken[] {
  const { mysql = false, brackets = false } = options;
  const tokens: SqlToken[] = [];
  const push = (kind: SqlToken['kind'], text: string, start: number, end: number): number => {
    tokens.push({ kind, text, start, end });
    return end;
  };
  const dollarTag = (at: number): string | undefined => {
    DOLLAR_QUOTE.lastIndex = at;
    return DOLLAR_QUOTE.exec(sql)?.[0];
  };
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] ?? '';
    const afterWord = i > 0 && WORD.test(sql[i - 1] ?? '');
    const tag = ch === '$' && !afterWord ? dollarTag(i) : undefined;
    if ((ch === '-' && sql[i + 1] === '-') || (mysql && ch === '#')) {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end;
    } else if (ch === '/' && sql[i + 1] === '*') i = skipBlockComment(sql, i);
    else if (tag !== undefined) {
      const body = i + tag.length;
      const close = sql.indexOf(tag, body);
      const bodyEnd = close < 0 ? sql.length : close;
      const end = close < 0 ? sql.length : close + tag.length;
      const before = tokens.at(-1)?.text.toLowerCase();
      if (before === 'as' || before === 'do') {
        for (const token of tokensOf(sql.slice(body, bodyEnd), options)) push(token.kind, token.text, token.start + body, token.end + body);
        i = end;
      } else i = push('string', sql.slice(body, bodyEnd), i, end);
    } else if (ch === "'" || ((ch === 'e' || ch === 'E') && sql[i + 1] === "'" && !afterWord)) {
      const quote = ch === "'" ? i : i + 1;
      const { text, end } = quotedAt(sql, quote, "'", mysql || quote !== i);
      i = push('string', text, i, end);
    } else if (CLOSING[ch] !== undefined && !(ch === '[' && !brackets && afterWord)) {
      const { text, end } = quotedAt(sql, i, CLOSING[ch] ?? ch, false);
      i = push('quoted', text, i, end);
    } else if (WORD.test(ch)) {
      let end = i + 1;
      while (end < sql.length && WORD.test(sql[end] ?? '')) end++;
      i = push('word', sql.slice(i, end), i, end);
    } else if (/\s/.test(ch)) i++;
    else i = push('symbol', ch, i, i + 1);
  }
  return tokens;
}

/** Index of the parenthesis that closes or opens each one; the end of the text when it never closes. */
export function parenPairs(tokens: readonly SqlToken[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  tokens.forEach((token, i) => {
    if (token.kind !== 'symbol') return;
    if (token.text === '(') open.push(i);
    else if (token.text === ')') {
      const start = open.pop();
      if (start === undefined) return;
      pairs.set(start, i);
      pairs.set(i, start);
    }
  });
  for (const start of open) pairs.set(start, tokens.length);
  return pairs;
}

interface Shadow {
  name: string;
  from: number;
  to: number;
  /** The parentheses around its query. */
  body: number;
  close: number;
}

interface Frame {
  clause?: UseAccess;
  /** Inside EXTRACT and its like, FROM is not a read. */
  noReads?: boolean;
}

/** Where each common table expression hides a table of the same name. */
function cteShadows(tokens: readonly SqlToken[], word: (i: number) => string, pairs: ReadonlyMap<number, number>): Shadow[] {
  const shadows: Shadow[] = [];
  const statementEnd = (from: number): number => {
    let i = from;
    while (i < tokens.length && word(i) !== ';' && word(i) !== ')') i = word(i) === '(' ? (pairs.get(i) ?? tokens.length) + 1 : i + 1;
    return i;
  };
  for (let i = 0; i < tokens.length; i++) {
    if (word(i) !== 'with') continue;
    const recursive = word(i + 1) === 'recursive';
    const found: { name: string; body: number; close: number }[] = [];
    let at = recursive ? i + 2 : i + 1;
    for (;;) {
      const name = tokens[at];
      if (!name || (name.kind !== 'word' && name.kind !== 'quoted')) break;
      let next = word(at + 1) === '(' ? (pairs.get(at + 1) ?? tokens.length) + 1 : at + 1;
      if (word(next) !== 'as') break;
      next++;
      while (word(next) === 'not' || word(next) === 'materialized') next++;
      if (word(next) !== '(') break;
      const close = pairs.get(next) ?? tokens.length;
      found.push({ name: name.text.toLowerCase(), body: next, close });
      if (word(close + 1) !== ',') break;
      at = close + 2;
    }
    const last = found.at(-1);
    if (!last) continue;
    const to = statementEnd(last.close + 1);
    for (const cte of found) shadows.push({ ...cte, from: recursive ? cte.body : cte.close, to });
  }
  return shadows;
}

/** Finds the uses of one text; what it is asked with may change from one text to the next. */
export type UsesFinder = (sql: string, options: Pick<UsesOptions, 'defaultSchema' | 'plpgsql'>) => CatalogUse[];

/**
 * The known tables and routines that the text of a view or a routine names. It is a reading of the words, for engines
 * that do not keep these links in their catalog: SQL built at run time stays unseen. The names are indexed once, as a
 * database has thousands of them and thousands of texts.
 */
export function usesFinder(known: readonly KnownObject[], options: Omit<UsesOptions, 'defaultSchema' | 'plpgsql'> = {}): UsesFinder {
  const { caseSensitive = false, mysql = false, brackets = false, database } = options;
  const fold = (name: string, quoted = false): string => (caseSensitive && (quoted || mysql) ? name : name.toLowerCase());
  const keyOf = (schema: string, name: string): string => `${schema}\u0000${name}`;
  const byName = new Map<string, KnownObject>();
  const asWritten = new Map<string, KnownObject>();
  for (const object of known) {
    byName.set(keyOf(fold(object.schema, true), fold(object.name, true)), object);
    if (database !== undefined) asWritten.set(keyOf(fold(object.schema, true), object.name), object);
  }
  return (sql, { defaultSchema, plpgsql = false }) => {
    const searchPath = typeof defaultSchema === 'string' ? [defaultSchema] : defaultSchema;
    const objectIn = (schemas: readonly string[], name: SqlToken): KnownObject | undefined => {
      for (const schema of schemas) {
        const object = asWritten.get(keyOf(schema, name.text)) ?? byName.get(keyOf(schema, fold(name.text, name.kind === 'quoted')));
        if (object) return object;
      }
      return undefined;
    };

    const tokens = tokensOf(sql, { mysql, brackets });
    const pairs = parenPairs(tokens);
    const word = (i: number): string => wordOf(tokens[i]);
    const nameAt = (i: number): SqlToken | undefined => {
      const token = tokens[i];
      return token && (token.kind === 'word' || token.kind === 'quoted') ? token : undefined;
    };
    const shadows = new Map<string, Shadow[]>();
    for (const shadow of cteShadows(tokens, word, pairs)) {
      const same = shadows.get(shadow.name);
      if (same) same.push(shadow);
      else shadows.set(shadow.name, [shadow]);
    }
    const found = new Map<string, CatalogUse>();
    const tablesAt: { at: number; object: KnownObject }[] = [];
    const add = (object: KnownObject, access: UseAccess): void => {
      const key = `${keyOf(object.schema, object.name)}\u0000${access}`;
      if (!found.has(key)) found.set(key, { schema: object.schema, name: object.name, access });
    };

    const isVerb = (i: number): boolean => !NOT_A_VERB_AFTER.has(word(i - 1));
    /** The word that says what happens to the name at `i`, past the options written between them. */
    const verbBefore = (i: number): number => {
      let j = i - 1;
      for (;;) {
        if (MODIFIERS.has(word(j))) j--;
        else if (word(j - 1) === 'or') j -= 2;
        else if (word(j) === ')' && word((pairs.get(j) ?? 0) - 1) === 'top') j = (pairs.get(j) ?? 0) - 2;
        else return j;
      }
    };
    const writes = (i: number, clause: UseAccess | undefined): boolean => {
      const j = verbBefore(i);
      const verb = word(j);
      if (verb === 'into') return !(mysql || plpgsql) || INSERTS.has(word(j - 1));
      if (verb === 'from') return word(j - 1) === 'delete';
      if (verb === 'update' || verb === 'delete' || verb === 'insert' || verb === 'replace') return isVerb(j);
      if (verb === 'table') return word(j - 1) === 'truncate';
      return verb === 'merge' || verb === 'truncate' || (verb === ',' && clause === 'write');
    };
    /** Names, maybe aliases, that the UPDATE or DELETE at `i` changes. */
    const targetsOf = (i: number): Set<string> => {
      const targets = new Set<string>();
      let k = i + 1;
      for (;;) {
        if (MODIFIERS.has(word(k)) || word(k) === 'from') k++;
        else if (word(k) === 'or') k += 2;
        else if (word(k) === 'top') k = (pairs.get(k + 1) ?? tokens.length) + 1;
        else break;
      }
      for (let name = nameAt(k); name; name = nameAt(k)) {
        if (word(k + 1) !== '.' || word(k + 2) === '*') targets.add(name.text.toLowerCase());
        while (word(k + 1) === '.') k += 2;
        if (word(k + 1) !== ',') break;
        k += 2;
      }
      return targets;
    };
    /** The tables or aliases that qualify what the SET of the UPDATE at `i` assigns. */
    const assignedBy = (i: number): Set<string> => {
      const assigned = new Set<string>();
      const past = (k: number): number => (word(k) === '(' ? (pairs.get(k) ?? tokens.length) + 1 : k + 1);
      let k = i + 1;
      while (k < tokens.length && word(k) !== 'set' && word(k) !== ';') k = past(k);
      while (word(k) === 'set' || word(k) === ',') {
        let column = k + 1;
        while (word(column + 1) === '.') column += 2;
        const table = column > k + 1 ? nameAt(column - 2) : undefined;
        if (table) assigned.add(table.text.toLowerCase());
        k = column + 1;
        while (k < tokens.length && !ENDS_VALUE.has(word(k))) k = past(k);
      }
      return assigned;
    };
    const aliasAfter = (end: number): string | undefined => {
      const at = word(end + 1) === 'as' ? end + 2 : end + 1;
      return NOT_AN_ALIAS.has(word(at)) ? undefined : nameAt(at)?.text.toLowerCase();
    };

    let frame: Frame = {};
    const outer: Frame[] = [];
    let targets = new Set<string>();
    let targetDepth = 0;
    /** The SET of a MySQL UPDATE says what changes, so the verb alone does not. */
    let bySet = false;
    let fetching = false;
    let ignoredFrom = -1;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token || token.kind === 'string') continue;
      const plain = word(i);
      const previous = word(i - 1);
      if (plain === '(') {
        const list = OPENS_LIST.has(previous) || (frame.clause === 'read' && (previous === ',' || previous === '('));
        outer.push(frame);
        frame = { ...(list && { clause: 'read' as const }), noReads: FROM_FUNCTIONS.has(previous) };
        continue;
      }
      if (plain === ')') {
        frame = outer.pop() ?? {};
        continue;
      }

      let end = i;
      const parts: (SqlToken | undefined)[] = [token];
      while (word(end + 1) === '.') {
        // T-SQL leaves the schema out of `database..name`.
        const omitted = database !== undefined && word(end + 2) === '.';
        const next = omitted ? undefined : tokens[end + 2];
        if (!omitted && !next) break;
        parts.push(next);
        end += omitted ? 1 : 2;
      }
      const name = parts.at(-1) ?? token;
      const owner = parts.at(-2);
      const from = parts.at(-3);
      const elsewhere = database !== undefined && (parts.length > 3 || (from !== undefined && from.text.toLowerCase() !== database.toLowerCase()));
      const cte = parts.length > 1 ? undefined : shadows.get(name.text.toLowerCase())?.find((shadow) => i >= shadow.from && i <= shadow.to);
      const schemas = owner ? [fold(owner.text, owner.kind === 'quoted')] : searchPath.map((schema) => fold(schema, true));
      const object = cte || elsewhere ? undefined : objectIn(schemas, name);
      const through = database === undefined ? undefined : cte;

      let access: UseAccess | undefined;
      if (object?.kind === 'routine') {
        // After INTO, the parenthesis opens the columns of a table named like the routine.
        // `=` calls only in `EXEC @result = name`; elsewhere it gives a variable the column of that name.
        const executed = !mysql && (EXECUTES.has(previous) || (previous === '=' && EXECUTES.has(word(i - 3))));
        const applied = word(end + 1) === '(' && previous !== 'into' && !object.procedure && !(mysql && writes(i, frame.clause));
        if (executed || previous === 'call' || applied) access = 'call';
      } else if ((object || through) && !(fetching && (previous === 'into' || previous === 'from'))) {
        const inList = (previous === ',' || previous === '(') && frame.clause === 'read';
        const updated = bySet && word(verbBefore(i)) === 'update';
        if (!updated && writes(i, frame.clause)) access = 'write';
        else if (!ASSIGNS.has(word(end + 1)) && (updated || (READS.has(word(verbBefore(i))) && verbBefore(i) !== ignoredFrom) || inList)) {
          const alias = aliasAfter(end) ?? name.text.toLowerCase();
          access = targetDepth === outer.length && targets.has(alias) ? 'write' : 'read';
        }
      }
      if (object && access) {
        add(object, access);
        if (object.kind === 'table') tablesAt.push({ at: i, object });
        i = end;
        continue;
      }
      // A change through a CTE lands on its table; with several, the words do not say on which.
      if (through && access === 'write') {
        const inside = new Set(tablesAt.filter(({ at }) => at > through.body && at < through.close).map((entry) => entry.object));
        const [only] = inside;
        if (only && inside.size === 1) add(only, 'write');
      }

      if ((plain === 'update' || plain === 'delete') && isVerb(i)) {
        const assigned = mysql && plain === 'update' ? assignedBy(i) : new Set<string>();
        bySet = assigned.size > 0;
        targets = bySet ? assigned : targetsOf(i);
        targetDepth = outer.length;
      } else if (plain === 'insert' || plain === ';') targets = new Set();

      if (plain === 'fetch') fetching = true;
      else if (FETCH_ENDS.has(plain)) fetching = false;

      const notARead = plain === 'from' && (frame.noReads || fetching || (previous === 'distinct' && ['is', 'not'].includes(word(i - 2))));
      if (notARead) ignoredFrom = i;
      else if (READS.has(plain) || (mysql && plain === 'update' && isVerb(i))) frame.clause = 'read';
      else if (plain === 'truncate') frame.clause = 'write';
      else if (CLEARS.has(plain)) delete frame.clause;
      i = end;
    }
    return [...found.values()];
  };
}

export const usesInSql = (sql: string, known: readonly KnownObject[], options: UsesOptions): CatalogUse[] => usesFinder(known, options)(sql, options);
