import type { SourceFile } from '../model.js';
import type { ModelReader, RawColumn, RawEntity, RawRelation } from './er-model.js';

interface PrismaField {
  name: string;
  type: string;
  list: boolean;
  optional: boolean;
  attrs: string;
}

interface PrismaModel {
  entity: RawEntity;
  fields: PrismaField[];
  blockAttrs: string[];
}

const BLOCK = /^\s*(model|enum|view|type)\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm;
const FIELD = /^(\w+)\s+([\w.]+)(\[\])?(\?)?(?:\(.*?\))?\s*(.*)$/;

const stripComments = (text: string): string => text.replace(/\/\/.*$/gm, '');
const listIn = (attr: string, key: string): string[] => new RegExp(`${key}\\s*:\\s*\\[([^\\]]*)\\]`).exec(attr)?.[1]?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
const blockList = (attrs: string[], name: string): string[][] =>
  attrs.filter((a) => a.startsWith(`@@${name}(`)).map((a) => /\[([^\]]*)\]/.exec(a)?.[1]?.split(',').map((s) => s.trim().replace(/\(.*$/, '')).filter(Boolean) ?? []);

/** The name in `@relation("name")`, which pairs the two ends when there are several. */
const relationName = (field: PrismaField): string | undefined => /@relation\(\s*(?:[^)]*?\bname\s*:\s*)?"([^"]*)"/.exec(field.attrs)?.[1];

function modelsOf(files: SourceFile[], repeated: Set<string>): Map<string, PrismaModel> {
  const models = new Map<string, PrismaModel>();
  for (const file of files) {
    for (const m of stripComments(file.content).matchAll(BLOCK)) {
      const [, kind, name = '', body = ''] = m;
      if (kind !== 'model') continue;
      const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
      const fields = lines.flatMap((line): PrismaField[] => {
        const f = FIELD.exec(line);
        return f ? [{ name: f[1] ?? '', type: f[2] ?? '', list: f[3] !== undefined, optional: f[4] !== undefined, attrs: f[5] ?? '' }] : [];
      });
      if (models.has(name)) repeated.add(name);
      models.set(name, { entity: { name, file: file.path, columns: [] }, fields, blockAttrs: lines.filter((l) => l.startsWith('@@')) });
    }
  }
  return models;
}

function relationsOf(model: PrismaModel, models: Map<string, PrismaModel>): RawRelation[] {
  const unique = new Set(blockList(model.blockAttrs, 'unique').filter((cols) => cols.length === 1).flat());
  return model.fields.flatMap((f): RawRelation[] => {
    const target = models.get(f.type);
    if (!target) return [];
    const columns = listIn(f.attrs, 'fields');
    const name = model.entity.name;
    const back = target.fields.filter((b) => b !== f && b.type === name && relationName(b) === relationName(f));
    if (columns.length === 0) return f.list && back.some((b) => b.list) ? [{ from: name, to: f.type, kind: 'many-to-many', columns: [], optional: true }] : [];
    const oneToOne = (back.length > 0 && back.every((b) => !b.list)) || (columns.length === 1 && (unique.has(columns[0] ?? '') || model.fields.some((x) => x.name === columns[0] && /@unique\b/.test(x.attrs))));
    const refColumns = listIn(f.attrs, 'references');
    return [{
      from: name,
      to: f.type,
      kind: oneToOne ? 'one-to-one' : 'many-to-one',
      columns,
      ...(refColumns.length > 0 && { refColumns }),
      optional: f.optional,
      label: f.name,
    }];
  });
}

function columnsOf(model: PrismaModel, models: Map<string, PrismaModel>): RawColumn[] {
  const pk = new Set(blockList(model.blockAttrs, 'id').flat());
  return model.fields
    .filter((f) => !models.has(f.type))
    .map((f) => ({
      name: f.name,
      type: f.list ? `${f.type}[]` : f.type,
      ...((pk.has(f.name) || /@id\b/.test(f.attrs)) && { pk: true }),
      ...(/@unique\b/.test(f.attrs) && { unique: true }),
      ...(f.optional && { nullable: true }),
    }));
}

/** Models of `schema.prisma` (or several `.prisma` files): scalar and enum fields as columns, `@relation` as links. */
export const readPrismaModel: ModelReader = async (files) => {
  const repeated = new Set<string>();
  const models = modelsOf(files.filter((f) => f.path.endsWith('.prisma')), repeated);
  if (models.size === 0) return undefined;
  for (const m of models.values()) m.entity.columns = columnsOf(m, models);
  const relations = [...models.values()].flatMap((m) => relationsOf(m, models));
  return { source: 'prisma', entities: [...models.values()].map((m) => m.entity), relations, ...(repeated.size > 0 && { repeated: [...repeated] }) };
};
