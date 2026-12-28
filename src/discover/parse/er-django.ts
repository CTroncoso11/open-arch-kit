import { toPosix } from '../model.js';
import { isProductionSource } from '../walk.js';
import { closingIndex, ensureColumns, splitTop, type ModelReader, type RawColumn, type RawEntity, type RawRelation } from './er-model.js';

interface DjangoField {
  name: string;
  kind: string;
  args: string[];
}

interface DjangoModel {
  name: string;
  file: string;
  bases: string[];
  abstract: boolean;
  fields: DjangoField[];
}

const CLASS = /^class\s+(\w+)\s*\(([^)]*)\)\s*:/gm;
const FIELD = /^[ \t]+(\w+)\s*(?::[^=\n]+)?=\s*(?:models\.)?(\w+(?:Field|Key))\s*\(/gm;
const TO_ONE: Record<string, RawRelation['kind']> = { ForeignKey: 'many-to-one', OneToOneField: 'one-to-one' };

const kwarg = (args: string[], key: string): string | undefined => args.find((a) => a.startsWith(`${key}=`))?.slice(key.length + 1).trim();
const isTrue = (args: string[], key: string): boolean => kwarg(args, key) === 'True';

/** The model a relation points to: `Author`, `'Author'`, `'app.Author'`, `'self'`. */
function targetOf(field: DjangoField, owner: string): string | undefined {
  const raw = kwarg(field.args, 'to') ?? field.args.find((a) => !a.includes('='));
  const name = raw?.replace(/^['"]|['"]$/g, '').split('.').pop();
  return name === 'self' ? owner : name;
}

function modelsIn(path: string, text: string): DjangoModel[] {
  const classes = [...text.matchAll(CLASS)];
  return classes.map((m, i) => {
    const body = text.slice(m.index + m[0].length, classes[i + 1]?.index ?? text.length);
    const fields = [...body.matchAll(FIELD)].map((f): DjangoField => {
      const open = f.index + f[0].length - 1;
      return { name: f[1] ?? '', kind: f[2] ?? '', args: splitTop(body.slice(open + 1, closingIndex(body, open) - 1), ',') };
    });
    const bases = splitTop(m[2] ?? '', ',').map((b) => b.split('.').pop() ?? b);
    return { name: m[1] ?? '', file: path, bases, abstract: /^\s+abstract\s*=\s*True/m.test(body), fields };
  });
}

function fieldsOf(m: DjangoModel, byName: Map<string, DjangoModel>, seen = new Set<string>()): DjangoField[] {
  seen.add(m.name);
  const inherited = m.bases.flatMap((b) => {
    const parent = byName.get(b);
    return parent && !seen.has(b) ? fieldsOf(parent, byName, seen) : [];
  });
  return [...inherited, ...m.fields];
}

const columnOf = (f: DjangoField, type: string): RawColumn => ({
  name: f.name,
  type,
  ...(isTrue(f.args, 'primary_key') && { pk: true }),
  ...(isTrue(f.args, 'unique') && { unique: true }),
  ...(isTrue(f.args, 'null') && { nullable: true }),
});

/** Django models (`class X(models.Model)`): fields as columns, `ForeignKey`, `OneToOneField` and `ManyToManyField` as links. */
export const readDjangoModel: ModelReader = async (files) => {
  const all = files
    .filter((f) => /\.py$/.test(f.path) && isProductionSource(toPosix(f.path)) && /from\s+django\.db\s+import\s+models|django\.db\.models/.test(f.content))
    .flatMap((f) => modelsIn(toPosix(f.path), f.content));
  const byName = new Map(all.map((m) => [m.name, m]));
  const isModel = (m: DjangoModel, seen = new Set<string>()): boolean =>
    m.bases.some((b) => {
      const parent = byName.get(b);
      if (b === 'Model') return true;
      if (!parent || seen.has(b)) return false;
      seen.add(b);
      return isModel(parent, seen);
    });
  const models = all.filter((m) => !m.abstract && isModel(m));
  if (models.length === 0) return undefined;
  const names = new Set(models.map((m) => m.name));
  const relations: RawRelation[] = [];
  const entities = models.map((m): RawEntity => {
    const entity: RawEntity = { name: m.name, file: m.file, columns: [] };
    const fields = fieldsOf(m, byName);
    if (!fields.some((f) => isTrue(f.args, 'primary_key'))) entity.columns.push({ name: 'id', type: 'AutoField', pk: true });
    for (const f of fields) {
      const to = targetOf(f, m.name);
      const kind = TO_ONE[f.kind];
      if (f.kind === 'ManyToManyField') {
        if (to !== undefined && names.has(to)) relations.push({ from: m.name, to, kind: 'many-to-many', columns: [], optional: true, label: f.name });
      } else if (kind && to !== undefined && names.has(to)) {
        const column = columnOf(f, to);
        ensureColumns(entity, [{ ...column, name: `${f.name}_id` }]);
        const toField = kwarg(f.args, 'to_field')?.replace(/^['"]|['"]$/g, '');
        relations.push({
          from: m.name,
          to,
          kind,
          columns: [`${f.name}_id`],
          ...(toField !== undefined && toField !== '' && { refColumns: [toField] }),
          optional: column.nullable === true,
          label: f.name,
        });
      } else if (!kind) ensureColumns(entity, [columnOf(f, f.kind)]);
    }
    return entity;
  });
  return { source: 'django', entities, relations };
};
