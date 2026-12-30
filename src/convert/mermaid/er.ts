import type { Cardinality, ColumnKey } from 'oak-format/engine/types.js';
import { type ErInput, IdPool, type Losses, pick, unquote } from '../shared.js';
import { CLASS_REF, MermaidStyles } from './class-defs.js';
import { baseFields, decodeText, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

export type EntityInput = ErInput['entities'][number];
export type ColumnInput = NonNullable<EntityInput['columns']>[number];
export type RelationInput = NonNullable<ErInput['relations']>[number];

const NAME = String.raw`("[^"]+"|[\w-]{1,${NAME_MAX}})`;
const SYMBOLIC = new RegExp(String.raw`^${NAME}\s*([|}o][|o{}])(--|\.\.)([|o{}][|o{])\s*${NAME}\s*(?::\s*(.*))?$`);
const WORDS = String.raw`(only one|zero or one|one or zero|one or more|one or many|many\(1\)|1\+|zero or more|zero or many|many\(0\)|0\+|1)`;
const VERBAL = new RegExp(String.raw`^${NAME}\s+${WORDS}\s+(to|optionally to)\s+${WORDS}\s+${NAME}\s*(?::\s*(.*))?$`, 'i');
const LONE = new RegExp(String.raw`^${NAME}(?:\s*\[\s*("[^"]*"|[^\]]*)\s*\])?$`);
const ENTITY_OPEN = new RegExp(String.raw`^${NAME}\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*\{\s*(\})?\s*$`);
const ATTRIBUTE = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)\s*,?)*)\s*(?:"([^"]*)")?\s*$/i;

/** An entity with its alias and its `:::name,name`; the quoted texts are taken whole, so what is inside of them stays. */
const STYLED = new RegExp(String.raw`("[^"]*"|[\w-]+)(\s*\[\s*(?:"[^"]*"|[^\]]{0,${NAME_MAX}})\s*\])?(${CLASS_REF}(?:\s*,\s*[\w-]+)*)?`, 'g');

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
      const a = ATTRIBUTE.exec(line);
      if (!a) {
        losses.add(convertTexts().er.unknownAttribute(line));
        continue;
      }
      const col: ColumnInput = { name: a[2] ?? '', type: (a[1] ?? '').replace(/~([^~]*)~/g, '<$1>') };
      const keys = (a[3] ?? '').toLowerCase().split(/[\s,]+/).filter((k): k is ColumnKey => k === 'pk' || k === 'fk' || k === 'uk');
      const key = KEY_ORDER.find((k) => keys.includes(k));
      if (key) col.key = key;
      if (keys.length > 1) losses.add(convertTexts().er.severalKeys(col.name, keys.join(', ').toUpperCase(), (key ?? '').toUpperCase()));
      if (a[4]) col.note = a[4];
      open.columns.push(col);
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
      if (!ent[3]) open = e;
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
