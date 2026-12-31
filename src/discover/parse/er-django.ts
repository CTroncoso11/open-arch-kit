import { toPosix } from '../model.js';
import { isProductionSource } from '../walk.js';
import { closingIndex, distinctNames, ensureColumns, sharedFolders, splitTop, type ModelReader, type RawColumn, type RawEntity, type RawRelation } from './er-model.js';

interface DjangoField {
  name: string;
  kind: string;
  args: string[];
}

interface DjangoModel {
  name: string;
  /** Folder of the app: the one with `models.py` or `models/`. */
  app: string;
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

const appOf = (path: string): string => /([^/]+)\/models(?:\.py$|\/)/.exec(path)?.[1] ?? '';

/** The model called `written` (`Author`, `app.Author`) as `from` sees it: its file, its app, then the nearest one. */
function modelNamed(written: string, from: DjangoModel, models: readonly DjangoModel[]): DjangoModel | undefined {
  const [name = '', owner] = written.split('.').reverse();
  const same = models.filter((m) => m.name === name);
  const near = (list: readonly DjangoModel[]): DjangoModel | undefined =>
    [...list].sort((a, b) => sharedFolders(b.file, from.file) - sharedFolders(a.file, from.file))[0];
  return same.find((m) => m.app === owner) ?? same.find((m) => m.file === from.file) ?? same.find((m) => m.app === from.app) ?? near(same);
}

/** The model a relation points to: `Author`, `'Author'`, `'app.Author'`, `'self'`, or the user model of the settings. */
function targetOf(field: DjangoField, owner: DjangoModel, models: readonly DjangoModel[], userModel: string | undefined): DjangoModel | undefined {
  const raw = (kwarg(field.args, 'to') ?? field.args.find((a) => !a.includes('=')))?.replace(/^['"]|['"]$/g, '');
  if (raw === 'self') return owner;
  const written = raw !== undefined && /(?:^|\.)AUTH_USER_MODEL$|^get_user_model\(\)$/.test(raw) ? userModel : raw;
  return written === undefined ? undefined : modelNamed(written, owner, models);
}

function modelsIn(path: string, text: string): DjangoModel[] {
  const classes = [...text.matchAll(CLASS)];
  return classes.map((m, i) => {
    const body = text.slice(m.index + m[0].length, classes[i + 1]?.index ?? text.length);
    /** After a field that never closes, each one is only read up to the next: to the end every time would never finish. */
    let isBroken = false;
    const fields = [...body.matchAll(FIELD)].map((f, at, all): DjangoField => {
      const open = f.index + f[0].length - 1;
      const text = isBroken ? body.slice(open, all[at + 1]?.index) : body.slice(open);
      const close = closingIndex(text, 0);
      isBroken ||= text[close - 1] !== ')';
      return { name: f[1] ?? '', kind: f[2] ?? '', args: splitTop(text.slice(1, close - 1), ',') };
    });
    const bases = splitTop(m[2] ?? '', ',').map((b) => b.split('.').pop() ?? b);
    return { name: m[1] ?? '', app: appOf(path), file: path, bases, abstract: /^\s+abstract\s*=\s*True/m.test(body), fields };
  });
}

function fieldsOf(m: DjangoModel, all: readonly DjangoModel[], seen = new Set<DjangoModel>()): DjangoField[] {
  seen.add(m);
  const inherited = m.bases.flatMap((b) => {
    const parent = modelNamed(b, m, all);
    return parent && !seen.has(parent) ? fieldsOf(parent, all, seen) : [];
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
  const isModel = (m: DjangoModel, seen = new Set<DjangoModel>()): boolean =>
    m.bases.some((b) => {
      if (b === 'Model') return true;
      const parent = modelNamed(b, m, all);
      if (!parent || seen.has(parent)) return false;
      seen.add(parent);
      return isModel(parent, seen);
    });
  const models = all.filter((m) => !m.abstract && isModel(m));
  if (models.length === 0) return undefined;
  const userModel = files.map((f) => (f.path.endsWith('.py') ? /^AUTH_USER_MODEL\s*=\s*['"]([\w.]+)['"]/m.exec(f.content)?.[1] : undefined)).find((name) => name !== undefined);
  const labels = distinctNames(models.map((m) => ({ name: m.name, file: m.app === '' ? m.file : `${m.file.slice(0, m.file.lastIndexOf(`${m.app}/models`))}${m.app}/models.py` })));
  const names = new Map(models.map((m, i) => [m, labels[i] ?? m.name]));
  const relations: RawRelation[] = [];
  const entities = models.map((m): RawEntity => {
    const from = names.get(m) ?? m.name;
    const entity: RawEntity = { name: from, file: m.file, columns: [] };
    const fields = fieldsOf(m, all);
    if (!fields.some((f) => isTrue(f.args, 'primary_key'))) entity.columns.push({ name: 'id', type: 'AutoField', pk: true });
    for (const f of fields) {
      const target = targetOf(f, m, models, userModel);
      const to = target && names.get(target);
      const kind = TO_ONE[f.kind];
      if (f.kind === 'ManyToManyField') {
        if (to !== undefined) relations.push({ from, to, kind: 'many-to-many', columns: [], optional: true, label: f.name });
      } else if (kind && to !== undefined) {
        const column = columnOf(f, to);
        ensureColumns(entity, [{ ...column, name: `${f.name}_id` }]);
        const toField = kwarg(f.args, 'to_field')?.replace(/^['"]|['"]$/g, '');
        relations.push({
          from,
          to,
          kind,
          columns: [`${f.name}_id`],
          ...(toField !== undefined && toField !== '' && { refColumns: [toField] }),
          optional: column.nullable === true,
          label: f.name,
        });
      } else if (kind) {
        // The table it points to is not in the code (the user of Django, a package), and the column is real.
        ensureColumns(entity, [{ ...columnOf(f, f.kind), name: `${f.name}_id` }]);
      } else ensureColumns(entity, [columnOf(f, f.kind)]);
    }
    return entity;
  });
  return { source: 'django', entities, relations };
};
