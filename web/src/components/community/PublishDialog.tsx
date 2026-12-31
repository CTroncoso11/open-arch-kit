import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { packageFrom, packageHash, writePack, type PackagePicks, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import { PACKAGE_LICENSES } from 'oak-format/engine/model/four/limits.js';
import { PACKAGE_CONTENT_KEYS, type PackageCopy } from 'oak-format/engine/model/four/types.js';
import { type JsonObject } from 'oak-format/engine/model/model.js';
import { CloudError, cloud, type CloudDoc } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { PACKAGE_LEVELS, packages, type PackageLevel, type PackageSummary, type PublishPackage } from '../../api/packages';
import { useUi } from '../../store/ui';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { useCloud } from '../cloud/state';
import { navigate, pkgHash } from '../cloud/route';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Dialog } from '../ui/Dialog';
import { CAPTION } from '../ui/Field';
import { Select } from '../ui/Select';
import { INPUT } from '../ui/TextInput';
import { licenceName } from './look';
import { useRestoreFocus } from './useRestoreFocus';
import { entriesOf } from './entries';
import type { ContentKey } from '../styles/package-parts';
import type { LoadStatus } from './load-status';

export interface PackageRemix {
  summary: PackageSummary;
  copy: PackageCopy;
  linkKey?: string | undefined;
}

/** A package already chosen from the open diagram. */
export interface PackageStart {
  content: JsonObject;
  picks: PackagePicks;
  /** The second part of the name. */
  name: string;
  title: string;
  license: string;
}

interface PublishDialogProps {
  open: boolean;
  onClose: () => void;
  /** Making my version of an existing package instead of packing a diagram. */
  remix?: PackageRemix;
  start?: PackageStart;
}

const PUBLISH_NEEDS = ['owner', 'diagram', 'contents', 'name', 'title', 'team', 'rights'] as const;
type PublishNeed = (typeof PUBLISH_NEEDS)[number];

const OWN_PART = /^[a-z][a-z\d-]{1,39}$/;
const VERSION_WAIT_MS = 200;
/** A field that only says something does not look like one to write in. */
const READ_ONLY = 'w-full min-w-0 rounded-xl border border-line px-2.5 py-1.5 text-[13px] text-muted placeholder:text-muted focus:border-brand focus:shadow-[0_0_0_2px_rgba(237,81,25,.18)] focus:outline-none pointer-coarse:min-h-11';

const availableOf = (content: JsonObject): Record<ContentKey, string[]> => ({
  palette: entriesOf(content.palette),
  colors: entriesOf(content.colors),
  styles: entriesOf(content.styles),
  motions: entriesOf(content.motions),
  packets: entriesOf(content.packets),
  icons: entriesOf(content.icons),
  values: entriesOf(content.values),
  templates: entriesOf(content.templates),
  transitions: entriesOf(content.transitions),
  effects: entriesOf(content.effects),
});

const picksOf = (picks: PackagePicks, key: ContentKey): readonly string[] => picks[key] ?? [];

const hasAnyPick = (picks: PackagePicks): boolean => PACKAGE_CONTENT_KEYS.some((key) => picksOf(picks, key).length > 0);

function licenseOf(value: string | undefined): (typeof PACKAGE_LICENSES)[number] {
  return PACKAGE_LICENSES.find((known) => known === value) ?? 'CC-BY-4.0';
}

function contentSummary(content: JsonObject): string[] {
  return PACKAGE_CONTENT_KEYS.flatMap((key) => entriesOf(content[key]));
}

/** Picks what goes in a package from a diagram, or makes my version of an existing package, and publishes it. */
export function PublishDialog({ open, onClose, remix, start }: PublishDialogProps) {
  const t = communityTexts();
  const teams = useCloud((s) => s.teams);
  const { busy, error, setError, run } = useAction();
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const [ownerInput, setOwnerInput] = useState('');
  const [ownerError, setOwnerError] = useState('');
  const [docs, setDocs] = useState<CloudDoc[]>([]);
  const [docsState, setDocsState] = useState<LoadStatus>('loading');
  const [docsError, setDocsError] = useState('');
  const [docId, setDocId] = useState('');
  const [content, setContent] = useState<JsonObject | undefined>(undefined);
  const [contentState, setContentState] = useState<'idle' | LoadStatus>('idle');
  const [contentError, setContentError] = useState('');
  const [picks, setPicks] = useState<PackagePicks>({});
  const [name, setName] = useState('');
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [versionState, setVersionState] = useState<'idle' | LoadStatus>('idle');
  const [versionError, setVersionError] = useState('');
  const [title, setTitle] = useState(remix?.summary.title ?? '');
  const [description, setDescription] = useState(remix?.summary.description ?? '');
  const [license, setLicense] = useState<(typeof PACKAGE_LICENSES)[number]>(licenseOf(remix?.summary.license ?? remix?.copy.license));
  const [level, setLevel] = useState<PackageLevel>(remix?.summary.level ?? 'public');
  const [teamId, setTeamId] = useState('');
  const [rights, setRights] = useState(false);
  useRestoreFocus(open);

  useEffect(() => {
    if (!open) return;
    setOwner(undefined);
    setOwnerInput('');
    setOwnerError('');
    setDocs([]);
    setDocsState('loading');
    setDocsError('');
    setDocId('');
    setContent(start?.content);
    setContentState(start ? 'ready' : 'idle');
    setContentError('');
    setPicks(start?.picks ?? {});
    setName(start?.name ?? '');
    setVersion(undefined);
    setVersionState('idle');
    setVersionError('');
    setTitle(remix?.summary.title ?? start?.title ?? '');
    setDescription(remix?.summary.description ?? '');
    setLicense(licenseOf(remix?.summary.license ?? remix?.copy.license ?? start?.license));
    setLevel(remix?.summary.level ?? 'public');
    setTeamId('');
    setRights(false);
    setError('');
  }, [open, remix, start, setError]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    packages
      .owner()
      .then((answer) => {
        if (!alive) return;
        setOwner(answer.owner);
        if (answer.owner) setOwnerInput(answer.owner);
      })
      .catch((err: unknown) => {
        if (alive) setOwnerError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || remix || start) return;
    let alive = true;
    setDocsState('loading');
    cloud
      .docs()
      .then((rows) => {
        if (!alive) return;
        setDocs(rows.filter((row) => row.role === 'owner' || row.role === 'edit'));
        setDocsState('ready');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setDocsState('error');
        setDocsError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [open, remix, start]);

  useEffect(() => {
    if (!open || remix || !docId) return;
    let alive = true;
    setContent(undefined);
    setContentState('loading');
    setContentError('');
    setPicks({});
    packages
      .diagram(docId)
      .then((diagram) => {
        if (!alive) return;
        setContent(diagram);
        setContentState('ready');
        const docTitle = docs.find((doc) => doc.id === docId)?.title;
        if (docTitle) setTitle((current) => (current.trim() === '' ? docTitle : current));
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setContentState('error');
        setContentError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [open, remix, docId, docs]);

  const available = useMemo(() => (content ? availableOf(content) : undefined), [content]);

  useEffect(() => {
    if (!open) return;
    const ownerName = owner ?? ownerInput.trim();
    const packageName = name.trim();
    if (!OWN_PART.test(ownerName) || !OWN_PART.test(packageName)) {
      setVersion(undefined);
      setVersionState('idle');
      setVersionError('');
      return;
    }
    let alive = true;
    setVersion(undefined);
    setVersionState('loading');
    setVersionError('');
    const timer = setTimeout(() => {
      packages
        .latest(ownerName, packageName)
        .then((found) => {
          if (!alive) return;
          setVersion(Math.max(found.latest, found.version) + 1);
          setVersionState('ready');
        })
        .catch((err: unknown) => {
          if (!alive) return;
          if (err instanceof CloudError && err.status === 404) {
            setVersion(1);
            setVersionState('ready');
          } else {
            setVersionState('error');
            setVersionError(errorText(err));
          }
        });
    }, VERSION_WAIT_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, owner, ownerInput, name]);

  const closure = useMemo((): { pack?: ReadPack; error: string } => {
    if (!open || remix || !content || !hasAnyPick(picks)) return { error: '' };
    try {
      return { pack: packageFrom(content, picks, { name: 'preview/preview', version: 1 }), error: '' };
    } catch (err) {
      return { error: errorText(err) };
    }
  }, [open, remix, content, picks]);

  const autoAdded = useMemo((): string[] => {
    if (!closure.pack) return [];
    return PACKAGE_CONTENT_KEYS.flatMap((key) => {
      const picked = picksOf(picks, key);
      return entriesOf(closure.pack?.copy[key])
        .filter((item) => !picked.includes(item))
        .map((item) => `${t.publish.pickCategory[key]}: ${item}`);
    });
  }, [closure.pack, picks, t]);

  const ownerName = owner ?? ownerInput.trim();
  const ownerOk = OWN_PART.test(ownerName);
  const packageName = name.trim();
  const nameOk = OWN_PART.test(packageName);
  const needs: Record<PublishNeed, boolean> = {
    owner: ownerOk,
    diagram: remix !== undefined || content !== undefined,
    contents: remix !== undefined || hasAnyPick(picks),
    name: nameOk,
    title: title.trim() !== '',
    team: level !== 'team' || teamId !== '',
    rights,
  };
  /** The first thing, from top to bottom, that publishing still waits for. */
  const missing = PUBLISH_NEEDS.find((need) => !needs[need]);
  const canSubmit = !busy && missing === undefined && versionState === 'ready' && version !== undefined && !closure.error;
  /** Until the server says whether the account has a name, nobody writes one. */
  const canName = owner === null || (owner === undefined && ownerError !== '');

  const close = (): void => {
    if (!busy) onClose();
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!canSubmit || version === undefined) return;
    void run(async () => {
      const finalOwner = owner || (await packages.claimOwner(ownerName));
      setOwner(finalOwner);
      const meta = {
        name: `${finalOwner}/${packageName}`,
        version,
        title: title.trim(),
        author: finalOwner,
        license,
      };
      let pack: ReadPack;
      if (remix) {
        const base: PackageCopy = { ...remix.copy, version, order: 1, title: meta.title, author: meta.author, license };
        pack = { name: meta.name, copy: { ...base, hash: packageHash(base) } };
      } else {
        if (!content) throw new Error(t.publish.contentLoading);
        pack = packageFrom(content, picks, meta);
      }
      const text = writePack(pack);
      const body: PublishPackage = {
        text,
        description: description.trim(),
        notes: '',
        level,
        ...(level === 'team' ? { teamId } : {}),
        ...(remix ? { basedOn: `${remix.summary.owner}/${remix.summary.name}`, ...(remix.linkKey === undefined ? {} : { basedOnKey: remix.linkKey }) } : {}),
        rights: true,
      };
      const published = await packages.publish(body);
      useUi.getState().notify(t.publish.published(`${published.owner}/${published.name}`));
      onClose();
      navigate(pkgHash(published.owner, published.name));
    });
  };

  const titleText = remix ? t.publish.remixTitle(`${remix.summary.owner}/${remix.summary.name}`) : t.publish.title;
  const licenseOptions = (remix?.summary.license === 'CC-BY-SA-4.0' ? [licenseOf(remix.summary.license)] : PACKAGE_LICENSES).map((value) => ({ value, label: licenceName(value) }));
  const levelOptions = PACKAGE_LEVELS.map((value) => ({ value, label: t.levels[value] }));
  const teamOptions = teams.map((team) => ({ value: team.id, label: team.name }));
  const summaryItems = content ? contentSummary(content) : [];

  return (
    <Dialog open={open} onClose={close} labelledBy="pubttl" className="w-[min(620px,calc(100vw-24px))]">
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-48px)] flex-col">
        <header className="border-b border-line px-5 pt-[18px] pb-3">
          <h2 id="pubttl" tabIndex={-1} data-autofocus className="text-[15px] font-bold text-navy outline-none wrap-anywhere">
            {titleText}
          </h2>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4 wrap-anywhere">
          {remix && (
            <p className="rounded-md border border-line bg-soft px-3 py-2 text-xs text-muted">{t.publish.remixNote(`${remix.summary.owner}/${remix.summary.name}`)}</p>
          )}

          <div className="flex flex-col gap-1">
            <label htmlFor="pubowner" className={CAPTION}>
              {t.publish.owner}
            </label>
            {canName ? (
              <input
                id="pubowner"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={ownerInput}
                onChange={(e) => setOwnerInput(e.target.value)}
                placeholder={t.publish.ownerPlaceholder}
                aria-invalid={ownerInput.trim() !== '' && !OWN_PART.test(ownerInput.trim())}
                className={INPUT}
              />
            ) : (
              <input id="pubowner" type="text" readOnly value={owner ?? ''} placeholder={t.common.loading} className={READ_ONLY} />
            )}
            {(owner || canName) && <p className="text-[11px] leading-normal text-muted">{owner ? t.publish.ownerClaimed : t.publish.ownerNote}</p>}
            {ownerInput.trim() !== '' && !OWN_PART.test(ownerInput.trim()) && (
              <p role="alert" className="text-xs text-risk">
                {t.publish.ownerInvalid}
              </p>
            )}
            {ownerError && (
              <p role="alert" className="text-xs text-risk">
                {ownerError}
              </p>
            )}
          </div>

          {!remix && (
            <div className="flex flex-col gap-1.5">
              {!start && (
                <label htmlFor="pubdoc" className={CAPTION}>
                  {t.publish.chooseDiagram}
                </label>
              )}
              {!start && docsState === 'loading' && <p className="text-xs text-muted">{t.publish.diagramsLoading}</p>}
              {docsState === 'error' && (
                <p role="alert" className="text-xs text-risk">
                  {t.publish.diagramsFailed(docsError)}
                </p>
              )}
              {docsState === 'ready' && docs.length === 0 && <p className="text-xs text-muted">{t.publish.noDiagrams}</p>}
              {docsState === 'ready' && docs.length > 0 && (
                <Select
                  id="pubdoc"
                  value={docId}
                  blank={t.publish.chooseDiagramPlaceholder}
                  options={docs.map((doc) => ({ value: doc.id, label: doc.title }))}
                  onChange={setDocId}
                  className="py-1"
                />
              )}
              {contentState === 'loading' && <p className="text-xs text-muted">{t.publish.contentLoading}</p>}
              {contentState === 'error' && (
                <p role="alert" className="text-xs text-risk">
                  {t.publish.contentFailed(contentError)}
                </p>
              )}
              {contentState === 'ready' && available && summaryItems.length === 0 && <p className="text-xs text-muted">{t.package.holdsEmpty}</p>}
              {contentState === 'ready' && available && summaryItems.length > 0 && (
                <div className="flex flex-col gap-2 rounded-md border border-line p-2.5">
                  <p className="text-xs font-bold text-navy">{t.publish.contentsTitle}</p>
                  <p className="text-[11px] leading-normal text-muted">{t.publish.contentsHelp}</p>
                  {PACKAGE_CONTENT_KEYS.map((key) => {
                    const items = available[key];
                    if (items.length === 0) return null;
                    return (
                      <fieldset key={key} className="flex flex-col gap-1">
                        <legend className={CAPTION}>{t.publish.pickCategory[key]}</legend>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          {items.map((item) => {
                            const checked = picksOf(picks, key).includes(item);
                            const id = `pub-${key}-${item}`;
                            return (
                              <Checkbox
                                key={item}
                                id={id}
                                label={item}
                                checked={checked}
                                onChange={(on) =>
                                  setPicks((old) => {
                                    const current = picksOf(old, key);
                                    const next = on ? [...current, item] : current.filter((known) => known !== item);
                                    return { ...old, [key]: next };
                                  })
                                }
                              />
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}
                  {autoAdded.length > 0 && (
                    <p role="note" className="text-xs text-blue">
                      {t.publish.autoAdded(autoAdded.join(', '))}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
              <label htmlFor="pubname" className={CAPTION}>
                {t.publish.name}
              </label>
              <input
                id="pubname"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.publish.namePlaceholder}
                aria-invalid={name.trim() !== '' && !OWN_PART.test(name.trim())}
                className={INPUT}
              />
              {name.trim() !== '' && !OWN_PART.test(name.trim()) && (
                <p role="alert" className="text-xs text-risk">
                  {t.publish.nameInvalid}
                </p>
              )}
              {nameOk && ownerOk && <p className="text-[11px] text-muted">{t.publish.fullName(ownerName, packageName)}</p>}
            </div>
            <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
              <label htmlFor="pubversion" className={CAPTION}>
                {t.publish.version}
              </label>
              <input id="pubversion" type="text" readOnly value={version ?? ''} placeholder={t.publish.versionWaiting} className={READ_ONLY} />
              {versionState === 'loading' && <p className="text-[11px] text-muted">{t.publish.versionChecking}</p>}
              {versionState === 'ready' && version !== undefined && <p className="text-[11px] text-muted">{t.publish.versionNext(version)}</p>}
              {versionState === 'error' && (
                <p role="alert" className="text-xs text-risk">
                  {t.publish.versionFailed(versionError)}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="pubtitle" className={CAPTION}>
              {t.publish.titleField}
            </label>
            <input id="pubtitle" type="text" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="pubdesc" className={CAPTION}>
              {t.publish.description}
            </label>
            <textarea
              id="pubdesc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.publish.descriptionPlaceholder}
              className={`${INPUT} min-h-[70px] resize-y leading-[1.45]`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="publicense" className={CAPTION}>
                {t.publish.license}
              </label>
              <Select id="publicense" value={license} options={licenseOptions} onChange={(value) => setLicense(licenseOf(value))} className="py-1" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="publevel" className={CAPTION}>
                {t.publish.level}
              </label>
              <Select
                id="publevel"
                value={level}
                options={levelOptions}
                onChange={(value) => {
                  const next = PACKAGE_LEVELS.find((known) => known === value);
                  if (next) setLevel(next);
                }}
                className="py-1"
              />
            </div>
            {level === 'team' && (
              <div className="col-span-2 flex flex-col gap-1">
                <label htmlFor="pubteam" className={CAPTION}>
                  {t.publish.team}
                </label>
                <Select id="pubteam" value={teamId} blank={t.publish.teamPlaceholder} options={teamOptions} onChange={setTeamId} className="py-1" />
              </div>
            )}
          </div>

          <Checkbox label={t.publish.rights} checked={rights} onChange={setRights} />

          {closure.error && (
            <p role="alert" className="text-xs text-risk">
              {closure.error}
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-risk">
              {t.publish.failed(error)}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
          {missing !== undefined && !busy && (
            <p id="pubmissing" className="min-w-0 text-xs leading-normal text-muted max-sm:w-full sm:flex-1">
              {t.publish.missing(t.publish.needs[missing])}
            </p>
          )}
          <Button onClick={close} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit} aria-describedby={missing === undefined ? undefined : 'pubmissing'}>
            {busy ? t.publish.publishing : t.publish.submit}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
