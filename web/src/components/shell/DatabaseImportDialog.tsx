import { useEffect, useState, type FormEvent } from 'react';
import { api, type DiscoverDbRequest } from '../../api/client';
import { errorText } from '../../api/errors';
import { SQL_DIALECTS, SQL_DIALECT_LABELS, type SqlDialect } from '../../../../src/convert/to-sql/dialects.ts';
import { stripExtension } from '../../spec/codec';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { INPUT } from '../ui/TextInput';
import { createFree, showLosses } from './convert';
import { createAndOpen } from './start/templates';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const DIALECT_OPTIONS = SQL_DIALECTS.map((value) => ({ value, label: SQL_DIALECT_LABELS[value] }));

const TEXTS = shellTexts().database;

const URL_HINT = (dialect: Exclude<SqlDialect, 'sqlite'>): string =>
  [dialect, ['', ':', '//'].join(''), TEXTS.urlUser, ':', TEXTS.urlSecret, '@', `host:5432/${TEXTS.urlDatabase}`].join('');

const splitList = (value: string): string[] | undefined => {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
};

const scrubMessage = (message: string, url: string): string => {
  const value = url.trim();
  let clean = value ? message.split(value).join('***') : message;
  if (value) {
    try {
      const parsed = new URL(value);
      if (parsed.password) {
        clean = clean.split(parsed.password).join('***');
        try {
          const decoded = decodeURIComponent(parsed.password);
          if (decoded) clean = clean.split(decoded).join('***');
        } catch {
          clean = clean.split(parsed.password).join('***');
        }
      }
    } catch {
      clean = value ? message.split(value).join('***') : message;
    }
  }
  return clean.replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/\s:@]*:)([^@\s/]+)(@)/g, '$1***$3');
};

export function DatabaseImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [dialect, setDialect] = useState<SqlDialect>('postgres');
  const [url, setUrl] = useState('');
  const [sqlitePath, setSqlitePath] = useState('');
  const [schemas, setSchemas] = useState('');
  const [tables, setTables] = useState('');
  const [full, setFull] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const clear = (): void => {
    setUrl('');
    setSqlitePath('');
    setSchemas('');
    setTables('');
    setFull(false);
    setError('');
  };

  useEffect(() => {
    if (!open) clear();
  }, [open]);

  const close = (): void => {
    clear();
    onClose();
  };

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    const connectionUrl = url.trim();
    const databasePath = sqlitePath.trim();
    if (dialect === 'sqlite' ? !databasePath : !connectionUrl) {
      setError(dialect === 'sqlite' ? TEXTS.missingPath : TEXTS.missingUrl);
      return;
    }
    const schemaList = splitList(schemas);
    const tableList = splitList(tables);
    const body: DiscoverDbRequest = {
      dialect,
      ...(dialect === 'sqlite' ? { sqlitePath: databasePath } : { url: connectionUrl }),
      ...(schemaList ? { schemas: schemaList } : {}),
      ...(tableList ? { tables: tableList } : {}),
      ...(full ? { full } : {}),
    };
    setBusy(true);
    setError('');
    try {
      const result = await api.discoverDb(body);
      const base = stripExtension(result.name.trim() || TEXTS.defaultName);
      await createAndOpen(() => createFree(base, '.json', result.text));
      showLosses(TEXTS.warnings, result.warnings);
      close();
    } catch (err) {
      setError(scrubMessage(errorText(err), connectionUrl));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="dbtitle" className="w-[520px]">
      <form onSubmit={(e) => void submit(e)} className="grid grid-cols-2 gap-3 px-5 pt-[18px] pb-4">
        <h2 id="dbtitle" className="col-span-2 text-[15px] font-bold text-navy">
          {TEXTS.title}
        </h2>
        <p className="col-span-2 text-xs leading-normal text-muted">
          {TEXTS.description}
        </p>
        <Field label={TEXTS.engine} htmlFor="dbmotor">
          <Select id="dbmotor" value={dialect} options={DIALECT_OPTIONS} onChange={(value) => setDialect(value as SqlDialect)} />
        </Field>
        {dialect === 'sqlite' ? (
          <Field label={TEXTS.sqlitePath} htmlFor="dbsqlite">
            <input
              id="dbsqlite"
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder={TEXTS.sqlitePlaceholder}
              value={sqlitePath}
              onChange={(e) => setSqlitePath(e.target.value)}
              className={`${INPUT} font-mono text-xs`}
            />
          </Field>
        ) : (
          <Field label={TEXTS.url} htmlFor="dburl">
            <input
              id="dburl"
              type="password"
              spellCheck={false}
              autoComplete="off"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={`${INPUT} font-mono text-xs`}
            />
            <p className="text-[11px] leading-snug text-muted">
              {TEXTS.urlShape}<code>{URL_HINT(dialect)}</code>
            </p>
          </Field>
        )}
        <Field label={TEXTS.schemas} htmlFor="dbschemas" half>
          <input
            id="dbschemas"
            type="text"
            spellCheck={false}
            autoComplete="off"
            placeholder={TEXTS.schemasPlaceholder}
            value={schemas}
            onChange={(e) => setSchemas(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label={TEXTS.tables} htmlFor="dbtables" half>
          <input
            id="dbtables"
            type="text"
            spellCheck={false}
            autoComplete="off"
            placeholder={TEXTS.tablesPlaceholder}
            value={tables}
            onChange={(e) => setTables(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Checkbox id="dbfull" label={TEXTS.full} checked={full} onChange={setFull} className="col-span-2" />
        <p role="alert" className="col-span-2 min-h-4 text-xs whitespace-pre-wrap text-risk">
          {error}
        </p>
        <div className="col-span-2 flex justify-end gap-2">
          <Button onClick={close}>{shellTexts().common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? TEXTS.busy : TEXTS.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
