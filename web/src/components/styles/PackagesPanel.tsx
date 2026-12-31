import { useRef, useState } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { usesOfPackage } from '../../../../src/model/look/packages.ts';
import { isChangedByHand, packageUses } from 'oak-format/engine/model/four/pack.js';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { errorText } from '../../api/errors';
import { packages } from '../../api/packages';
import { watchPlace } from '../../store/doc';
import { editPackage } from '../../store/four-commands';
import { useUi } from '../../store/ui';
import { useCollab } from '../cloud/state';
import { Parts } from '../shell/DefinitionRow';
import { DefinitionsPanel, type OpenFile } from '../shell/DefinitionsPanel';
import { Button } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { FavouritePackages } from './FavouritePackages';
import { placesOf } from './look';
import { contentOf, packageChanges, packagesIn, type KindNames } from './package-parts';
import { RemoveConfirm } from './RemoveConfirm';
import { SaveAsPackage } from './SaveAsPackage';
import { publishedName, putPackage, useLatest, type Latest } from './use-package';

const { common, packages: texts } = fourPanelTexts();
const kindNames = communityTexts().publish.pickCategory;
const { remove: removeLabel } = inspectorTexts().styles;

const DISCLOSE = 'inline-flex cursor-pointer list-none items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden';

const NamesByKind = ({ of }: { of: readonly KindNames[] }) => (
  <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
    {of.map(({ kind, names }) => (
      <li key={kind} className="break-words">
        <b className="font-semibold text-navy">{kindNames[kind]}:</b> {names.join(', ')}
      </li>
    ))}
  </ul>
);

function NewVersion({ name, now, next, onUpdate }: { name: string; now: PackageCopy; next: PackageCopy; onUpdate: () => void }) {
  const { added, removed, changed } = packageChanges(now, next);
  const groups = [
    { title: texts.brings, of: added },
    { title: texts.takesAway, of: removed },
    { title: texts.changes, of: changed },
  ].filter(({ of }) => of.length > 0);
  return (
    <div role="group" aria-label={texts.newer(next.version)} className="flex flex-col gap-1.5 rounded-[13px] bg-soft p-2.5 text-xs leading-[1.5] text-ink">
      <p className="m-0">{texts.newer(next.version)}</p>
      {groups.length === 0 && <p className="m-0 text-muted">{texts.sameContent}</p>}
      {groups.map(({ title, of }) => (
        <div key={title}>
          <span className={CAPTION}>{title}</span>
          <NamesByKind of={of} />
        </div>
      ))}
      <Button className="self-start" onClick={onUpdate} aria-label={texts.updateNamed(name, next.version)}>
        {texts.update}
      </Button>
    </div>
  );
}

interface PackageRowProps {
  file: JsonObject;
  name: string;
  copy: PackageCopy;
  /** What the community has of it. */
  latest: Latest | undefined;
  isOnline: boolean;
  onRemoved: () => void;
}

function PackageRow({ file, name, copy, latest, isOnline, onRemoved }: PackageRowProps) {
  const [isAsking, setAsking] = useState(false);
  const [isRestoring, setRestoring] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pieces = packageUses(file, name);
  /** To find them walks all the file, so it is only done to take the package out. */
  const places = () => placesOf(file, usesOfPackage(file, name));
  const content = contentOf(copy);
  const remove = (): void => {
    setAsking(false);
    if (editPackage({ action: 'remove', name, ...(pieces > 0 || places().length > 0 ? { force: true } : {}) }).changed) onRemoved();
  };
  const restore = async (): Promise<void> => {
    setRestoring(true);
    const isStillHere = watchPlace();
    try {
      const { text } = await packages.version(...publishedName(name), copy.version);
      if (isStillHere()) putPackage(text);
    } catch (err) {
      useUi.getState().notify(texts.restoreFailed(errorText(err)), 'bad');
    } finally {
      setRestoring(false);
    }
  };
  return (
    <li className="flex flex-col gap-1.5 rounded border border-line bg-white px-2.5 py-2">
      <div className="flex min-w-0 items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[13px] text-navy">{copy.title ?? name}</b>
          <span className="block text-[11px] leading-4 break-words text-muted">
            <Parts of={[...(copy.title === undefined ? [] : [name]), texts.version(copy.version), ...(copy.author ? [texts.by(copy.author)] : []), ...(copy.license ? [copy.license] : []), common.pieces(pieces)]} />
          </span>
        </div>
        <IconButton ref={button} variant="ghost" label={removeLabel(name)} onClick={() => (pieces > 0 || places().length > 0 ? setAsking(true) : remove())}>
          <Glyph name="remove" className="size-4" />
        </IconButton>
      </div>
      {isAsking && (
        <RemoveConfirm
          name={name}
          places={places()}
          about={texts.loseLook(pieces)}
          action={texts.remove}
          onRemove={remove}
          onCancel={() => {
            setAsking(false);
            button.current?.focus();
          }}
        />
      )}
      <details className="group/contents text-xs text-muted">
        <summary className={DISCLOSE}>
          <Glyph name="chevron" className="size-2.5 -rotate-90 transition-transform group-open/contents:rotate-0 motion-reduce:transition-none" />
          {texts.contents}
        </summary>
        {content.length === 0 ? <p className="m-0 mt-1">{texts.emptyContents}</p> : <NamesByKind of={content} />}
      </details>
      {isChangedByHand(copy) && (
        <div className="flex flex-col gap-1.5 rounded-[13px] bg-prop-soft p-2.5 text-xs leading-[1.5] text-[#5e4a00]">
          <b>{texts.changedByHand}</b>
          <span>{texts.changedByHandHint}</span>
          {isOnline && (
            <Button className="self-start" disabled={isRestoring} onClick={() => void restore()}>
              {texts.restore}
            </Button>
          )}
        </div>
      )}
      {latest && latest.pack.copy.version > copy.version && <NewVersion name={name} now={copy} next={latest.pack.copy} onUpdate={() => putPackage(latest.text)} />}
    </li>
  );
}

function PanelBody({ file, locked }: OpenFile) {
  const isOnline = useCollab();
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const list = Object.entries(packagesIn(file)).sort(([a], [b]) => a.localeCompare(b));
  const { latest, error, retry } = useLatest(list.map(([name]) => name), isOnline);
  const addFile = async (chosen: File | undefined): Promise<void> => {
    if (!chosen) return;
    const isStillHere = watchPlace();
    try {
      const text = await chosen.text();
      if (isStillHere()) putPackage(text);
    } catch (err) {
      useUi.getState().notify(texts.notBrought(errorText(err)), 'bad');
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div ref={body} tabIndex={-1} className="outline-none">
      <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0 px-3.5">
        <p className="m-0 text-xs leading-[1.55] text-muted">{texts.hint}</p>
        <div role="group" aria-label={texts.add} className="flex flex-col gap-2">
          <span className={CAPTION}>{texts.add}</span>
          <input ref={input} type="file" accept=".oakpack" aria-label={texts.addFile} tabIndex={-1} hidden onChange={(e) => void addFile(e.target.files?.[0])} />
          <Button onClick={() => input.current?.click()}>{texts.addFile}</Button>
          {isOnline && (
            <>
              <FavouritePackages />
              <a href="#/p" className="self-start rounded-sm text-xs font-semibold text-brand-dark underline focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:content-center">
                {texts.community}
              </a>
            </>
          )}
        </div>
        {list.length === 0 ? (
          <p className="m-0 text-xs leading-[1.55] text-muted">{texts.none}</p>
        ) : (
          <ul aria-label={texts.list} className="m-0 flex list-none flex-col gap-2 p-0">
            {list.map(([name, copy]) => (
              <PackageRow key={name} {...{ file, name, copy, isOnline }} latest={latest[name]} onRemoved={() => body.current?.focus()} />
            ))}
          </ul>
        )}
        {error !== undefined && (
          <div className="flex flex-col gap-1.5 text-xs leading-[1.55] text-muted">
            <p role="status" className="m-0">
              {texts.checkFailed(error)}
            </p>
            <Button className="self-start" onClick={retry}>
              {texts.retry}
            </Button>
          </div>
        )}
      </fieldset>
      <div className="px-3.5 pt-4">
        <SaveAsPackage file={file} isOnline={isOnline} />
      </div>
    </div>
  );
}

/** The packages that the open file carries. */
export const PackagesPanel = () => (
  <DefinitionsPanel title={texts.title} count={(file) => texts.count(Object.keys(packagesIn(file)).length)} imported={common.imported}>
    {(open) => <PanelBody {...open} />}
  </DefinitionsPanel>
);
