import type { Cardinality, ColumnKey } from 'oak-format/engine/types.js';
import { type ErInput, IdPool, type Losses, pick, unquote } from '../shared.js';
import { CLASS_REF, MermaidStyles } from './class-defs.js';
import { baseFields, decodeText, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

export type EntityInput = ErInput['entities'][number];
export type ColumnInput = NonNullable<EntityInput['columns']>[number];
export type RelationInput = NonNullable<ErInput['relations']>[number];

const LETTERS = String.raw`[\p{L}\p{N}\p{M}_-]`;
const NAME = String.raw`("[^"]+"|${LETTERS}{1,${NAME_MAX}})`;
const SYMBOLIC = new RegExp(String.raw`^${NAME}\s*([|}o][|o{}])(--|\.\.)([|o{}][|o{])\s*${NAME}\s*(?::\s*(.*))?$`, 'u');
const WORDS = String.raw`(only one|zero or one|one or zero|one or more|one or many|many\(1\)|1\+|zero or more|zero or many|many\(0\)|0\+|1)`;
const VERBAL = new RegExp(String.raw`^${NAME}\s+${WORDS}\s+(to|optionally to)\s+${WORDS}\s+${NAME}\s*(?::\s*(.*))?$`, 'iu');
const LONE = new RegExp(String.raw`^${NAME}(?:\s*\[\s*("[^"]*"|[^\]]*)\s*\])?$`, 'u');
const ENTITY_OPEN = new RegExp(String.raw`^${NAME}\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*\{\s*(?:([^{}]*?)\s*(\}))?\s*$`, 'u');
/** The words, the notes and the marks between columns of an entity that is written in one line. */
const INLINE = /"[^"]*"?|[,;]|(?:\([^()"]*\)|[^\s,;"(]+|\()+/g;
const isKey = (word: string | undefined): boolean => /^(?:PK|FK|UK)$/i.test(word ?? '');
const isWord = (token: string | undefined): token is string => token !== undefined && !/^[",;]/.test(token);
const ATTRIBUTE = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)\s*,?)*)\s*(?:"([^"]*)")?\s*$/i;

/** An entity with its alias and its `:::name,name`; the quoted texts are taken whole, so what is inside of them stays. */
const STYLED = new RegExp(String.raw`("[^"]*"|${LETTERS}+)(\s*\[\s*(?:"[^"]*"|[^\]]{0,${NAME_MAX}})\s*\])?(${CLASS_REF}(?:\s*,\s*[\w-]+)*)?`, 'gu');

const WORD_CARD: Record<string, Cardinality> = {
  'only one': 'one', '1': 'one',
  'zero or one': 'zero-one', 'one or zero': 'zero-one',
  'one or more': 'many', 'one or many': 'many', 'many(1)': 'many', '1+': 'many',
  'zero or more': 'zero-many', 'zero or many': 'zero-many', 'many(0)': 'zero-many', '0+': 'zero-many',
};

function symbolCard(token: string): Cardinality {
  const many = /[{}]/.test(token);
  const zero = token.includes('o');
  if (many) return zero ? 'zero-many' : 'many';
  return zero ? 'zero-one' : 'one';
}

const KEY_ORDER: ColumnKey[] = ['pk', 'fk', 'uk'];

export function importEr(src: MermaidSource, losses: Losses): ErInput {
  const pool = new IdPool();
  const entities = new Map<string, EntityInput & { columns: ColumnInput[] }>();
  const relations: RelationInput[] = [];
  const styles = new MermaidStyles(losses);
  /** The name in Mermaid of each entity. */
  const raws = new Map<string, string>();

  const entity = (rawIn: string): EntityInput & { columns: ColumnInput[] } => {
    const raw = unquote(rawIn);
    const id = pool.id(raw, 'e');
    let e = entities.get(id);
    if (!e) {
      e = { id, columns: [] };
      raws.set(id, raw);
      if (id !== raw) e.label = raw;
      entities.set(id, e);
    }
    return e;
  };

  const attribute = (to: { columns: ColumnInput[] }, line: string): void => {
    const a = ATTRIBUTE.exec(line);
    if (a) column(to, a[1] ?? '', a[2] ?? '', a[3] ?? '', a[4]);
    else losses.add(convertTexts().er.unknownAttribute(line));
  };

  /** `type name PK, FK "note"`, one after the other, with or without a `,` or a `;` between them. */
  const inlineAttributes = (to: { columns: ColumnInput[] }, body: string): void => {
    const tokens = body.match(INLINE) ?? [];
    let i = 0;
    while (i < tokens.length) {
      const type = tokens[i++] ?? '';
      if (type === ',' || type === ';') continue;
      const name = tokens[i];
      if (!isWord(type) || !isWord(name)) {
        losses.add(convertTexts().er.unknownAttribute(type));
        continue;
      }
      i++;
      const keys: string[] = [];
      while (isKey(tokens[i])) {
        keys.push(tokens[i] ?? '');
        i += tokens[i + 1] === ',' ? 2 : 1;
      }
      const note = tokens[i]?.startsWith('"') ? tokens[i++]?.replaceAll('"', '') : undefined;
      column(to, type, name, keys.join(','), note);
    }
  };

  const column = (to: { columns: ColumnInput[] }, type: string, name: string, keyWords: string, note?: string): void => {
    const col: ColumnInput = { name, type: type.replace(/~([^~]*)~/g, '<$1>') };
    const keys = keyWords.toLowerCase().split(/[\s,]+/).filter((k): k is ColumnKey => k === 'pk' || k === 'fk' || k === 'uk');
    const key = KEY_ORDER.find((k) => keys.includes(k));
    if (key) col.key = key;
    if (keys.length > 1) losses.add(convertTexts().er.severalKeys(col.name, keys.join(', ').toUpperCase(), (key ?? '').toUpperCase()));
    if (note) col.note = decodeText(note);
    to.columns.push(col);
  };

  let open: (EntityInput & { columns: ColumnInput[] }) | undefined;
  const withoutClasses = (line: string): string =>
    line.replace(STYLED, (_whole, raw: string, alias?: string, classes?: string) => {
      for (const name of classes?.slice(3).split(',') ?? []) styles.use(unquote(raw), name.trim());
      return raw + (alias ?? '');
    });
  for (const { text } of src.lines) {
    const line = open ? text.trim() : withoutClasses(text.trim());
    if (!line) continue;
    if (open) {
      if (line === '}') {
        open = undefined;
        continue;
      }
      attribute(open, line);
      continue;
    }
    const sym = SYMBOLIC.exec(line);
    if (sym) {
      const r: RelationInput = {
        from: entity(sym[1] ?? '').id,
        to: entity(sym[5] ?? '').id,
        fromCard: symbolCard(sym[2] ?? ''),
        toCard: symbolCard(sym[4] ?? ''),
      };
      if (sym[3] === '--') r.identifying = true;
      const label = oneLine(decodeText(unquote(sym[6] ?? '')));
      if (label) r.label = label;
      relations.push(r);
      continue;
    }
    const verbal = VERBAL.exec(line);
    if (verbal) {
      const r: RelationInput = {
        from: entity(verbal[1] ?? '').id,
        to: entity(verbal[5] ?? '').id,
        fromCard: pick(WORD_CARD, (verbal[2] ?? '').toLowerCase()) ?? 'one',
        toCard: pick(WORD_CARD, (verbal[4] ?? '').toLowerCase()) ?? 'zero-many',
      };
      if ((verbal[3] ?? '').toLowerCase() === 'to') r.identifying = true;
      const label = oneLine(decodeText(unquote(verbal[6] ?? '')));
      if (label) r.label = label;
      relations.push(r);
      continue;
    }
    const ent = ENTITY_OPEN.exec(line);
    if (ent) {
      const e = entity(ent[1] ?? '');
      if (ent[2] !== undefined && ent[2].trim() !== '') e.label = oneLine(decodeText(unquote(ent[2])));
      inlineAttributes(e, ent[3] ?? '');
      if (!ent[4]) open = e;
      continue;
    }
    if (/^direction\s/.test(line)) {
      losses.add(convertTexts().er.direction);
      continue;
    }
    if (styles.read(line)) continue;
    const lone = LONE.exec(line);
    if (lone) {
      const e = entity(lone[1] ?? '');
      if (lone[2]) e.label = oneLine(decodeText(unquote(lone[2])));
      continue;
    }
    losses.skipped(line);
  }

  if (entities.size === 0) throw new Error(convertTexts().er.noEntities);
  const spec: ErInput = {
    type: 'er',
    ...baseFields(src),
    ...styles.definitions(),
    entities: [...entities.values()].map(({ columns, ...e }) => ({ ...e, ...(columns.length > 0 ? { columns } : {}), ...styles.box(raws.get(e.id) ?? e.id) })),
    relations,
  };
  styles.report();
  return spec;
}
