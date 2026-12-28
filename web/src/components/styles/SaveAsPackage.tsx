import { useEffect, useRef, useState } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { PACKAGE_LICENSES, PACKAGE_NAME, PACKAGE_VERSION_MAX } from 'oak-format/engine/model/four/limits.js';
import { packageFrom, writePack, type PackagePicks } from 'oak-format/engine/model/four/pack.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { errorText } from '../../api/errors';
import { saveBlob } from '../../export/actions';
import { useUi } from '../../store/ui';
import { PublishDialog, type PackageStart } from '../community/PublishDialog';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { CAPTION, Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { TextInput } from '../ui/TextInput';
import { contentOf } from './package-parts';

const texts = fourPanelTexts().packages;
const kindNames = communityTexts().publish.pickCategory;
const { cancel } = inspectorTexts().styles;
const LICENSES = PACKAGE_LICENSES.map((value) => ({ value, label: value }));
const NEW: Readonly<Record<'name' | 'version' | 'title' | 'author' | 'license', string>> = { name: '', version: '1', title: '', author: '', license: 'CC-BY-4.0' };

/** What is wrong, and the field that has it. */
interface Problem {
  text: string;
  field?: 'name' | 'version';
}

const ProblemText = ({ children }: { children: string }) => (
  <p id="pack-problem" role="alert" className="m-0 text-xs text-risk">
    {children}
  </p>
);

const versionFrom = (written: string): number | undefined => {
  const version = Number(written);
  return Number.isInteger(version) && version >= 1 && version <= PACKAGE_VERSION_MAX ? version : undefined;
};

/** Makes a package of what the file defines, to keep it as a file or to publish it. */
export function SaveAsPackage({ file, isOnline }: { file: JsonObject; isOnline: boolean }) {
  const [isOpen, setOpen] = useState(false);
  const [isPublishing, setPublishing] = useState(false);
  /** Undefined until it is asked for. */
  const [start, setStart] = useState<PackageStart>();
  const [about, setAbout] = useState(NEW);
  /** What stays out, as `kind name`: a definition that is made later goes in. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<Problem>();
  const door = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (isOpen) form.current?.querySelector('input')?.focus();
  }, [isOpen]);

  const content = contentOf(file);
  if (content.length === 0) return <p className="m-0 text-xs leading-[1.55] text-muted">{texts.nothingToSave}</p>;

  const set = (change: Partial<typeof NEW>): void => setAbout((now) => ({ ...now, ...change }));
  const pick = (key: string, isIn: boolean): void => setLeft((now) => new Set(isIn ? [...now].filter((other) => other !== key) : [...now, key]));
  const close = (): void => {
    setOpen(false);
    door.current?.focus();
  };
  const picks: PackagePicks = Object.fromEntries(content.map(({ kind, names }) => [kind, names.filter((one) => !left.has(`${kind} ${one}`))]).filter(([, names]) => names?.length));
  const publish = (): void => {
    if (Object.keys(picks).length === 0) return setError({ text: texts.noPicks });
    setError(undefined);
    setStart({ content: file, picks, name: about.name.slice(about.name.indexOf('/') + 1), title: about.title, license: about.license });
    setPublishing(true);
  };
  const refuse = (field: 'name' | 'version', text: string): void => {
    setError({ field, text });
    form.current?.querySelector<HTMLInputElement>(`#pack-${field}`)?.focus();
  };
  const wrong = (field: Problem['field']) => (error?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'pack-problem' } : {});
  const save = (): void => {
    const { name, title, author, license } = about;
    const version = versionFrom(about.version);
    if (!PACKAGE_NAME.test(name)) return refuse('name', texts.badName);
    if (version === undefined) return refuse('version', texts.badVersion(PACKAGE_VERSION_MAX));
    if (Object.keys(picks).length === 0) return setError({ text: texts.noPicks });
    try {
      const pack = packageFrom(file, picks, { name, version, ...(title.trim() ? { title: title.trim() } : {}), ...(author.trim() ? { author: author.trim() } : {}), license });
      const saved = `${name.replace('/', '-')}-${version}.oakpack`;
      saveBlob(new Blob([writePack(pack)], { type: 'text/plain;charset=utf-8' }), saved);
      setError(undefined);
      useUi.getState().notify(texts.downloaded(saved), 'good');
    } catch (err) {
      setError({ text: errorText(err) });
    }
  };
  return (
    <>
      <Button ref={door} aria-expanded={isOpen} className="w-full" onClick={() => (isOpen ? close() : setOpen(true))}>
        {texts.saveAs}
      </Button>
      {isOpen && (
        <form
          ref={form}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || isPublishing) return;
            e.stopPropagation();
            close();
          }}
          className="flex flex-col gap-2.5 pt-3"
        >
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            <Field label={texts.name} htmlFor="pack-name">
              <TextInput id="pack-name" mode="live" placeholder={texts.namePlaceholder} value={about.name} {...wrong('name')} onCommit={(name) => set({ name })} />
              {error?.field === 'name' && <ProblemText>{error.text}</ProblemText>}
            </Field>
            <Field label={texts.titleField} htmlFor="pack-title">
              <TextInput id="pack-title" mode="live" value={about.title} onCommit={(title) => set({ title })} />
            </Field>
            <Field label={texts.author} htmlFor="pack-author">
              <TextInput id="pack-author" mode="live" value={about.author} onCommit={(author) => set({ author })} />
            </Field>
            <Field half label={texts.versionNumber} htmlFor="pack-version">
              <TextInput id="pack-version" mode="live" type="number" min={1} max={PACKAGE_VERSION_MAX} value={about.version} {...wrong('version')} onCommit={(version) => set({ version })} />
              {error?.field === 'version' && <ProblemText>{error.text}</ProblemText>}
            </Field>
            <Field half label={texts.license} htmlFor="pack-license">
              <Select id="pack-license" value={about.license} options={LICENSES} onChange={(license) => set({ license })} />
            </Field>
          </div>
          {content.map(({ kind, names }) => (
            <fieldset key={kind} className="m-0 min-w-0 border-0 p-0">
              <legend className={CAPTION}>{kindNames[kind]}</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {names.map((name) => (
                  <Checkbox key={name} label={name} checked={!left.has(`${kind} ${name}`)} onChange={(isIn) => pick(`${kind} ${name}`, isIn)} />
                ))}
              </div>
            </fieldset>
          ))}
          {error !== undefined && error.field === undefined && <ProblemText>{error.text}</ProblemText>}
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" variant="primary">
              {texts.download}
            </Button>
            {isOnline && <Button onClick={publish}>{texts.publish}</Button>}
            <Button onClick={close}>{cancel}</Button>
          </div>
        </form>
      )}
      {start && <PublishDialog open={isPublishing} onClose={() => setPublishing(false)} start={start} />}
    </>
  );
}
