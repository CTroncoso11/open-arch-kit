import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { readPack, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import { PACKAGE_LICENSES, PACKAGE_NAME } from 'oak-format/engine/model/four/limits.js';
import { PACKAGE_CONTENT_KEYS } from 'oak-format/engine/model/four/types.js';
import { CloudError, cloud, type CloudDoc } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { packages, type PackageVersion, type PackageVersionRow } from '../../api/packages';
import { saveBlob } from '../../export/actions';
import { useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { copyWithNotice } from '../cloud/copy';
import { docHash, navigate, pkgHash, PACKAGES_HASH } from '../cloud/route';
import { updatedLabel, useCloud } from '../cloud/state';
import { Button, TOUCH_TARGET } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { CommunityMain, EMPTY_BOX, licenceName, NeedsAccount, OfficialMark, TAG, TEXT_LINK, TEXT_LINK_HERE } from './look';
import { OwnPackage } from './OwnPackage';
import { shareLink } from './share-link';
import { PackagePreview } from './PackagePreview';
import { PublishDialog, type PackageRemix } from './PublishDialog';
import { ReportDialog } from './ReportDialog';
import { applyPackageToOpen, queuePackageUse, startPackageTry } from './package-actions';
import { useInSight } from '../../hooks/useInSight';
import { entriesOf } from './entries';
import type { LoadStatus } from './load-status';

interface PackagePageProps {
  owner: string;
  name: string;
  version: number | undefined;
  /** The key of the address, for a package that opens with a link. */
  linkKey?: string | undefined;
}

interface Parsed {
  pack?: ReadPack;
  error?: string;
}

interface VersionsState {
  status: LoadStatus;
  rows: PackageVersionRow[];
  error: string;
}

/** Diagrams that «Usar en» shows before the button that shows the rest. */
const SHORT_LIST = 5;
const BOX = 'rounded-md border border-line bg-white';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1.5">
      <h2 className="text-[10px] font-bold tracking-[.12em] text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

/** One diagram where the package can go: the whole row uses it. */
function UseRow({ title, disabled, onUse }: { title: string; disabled: boolean; onUse: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onUse}
      className={`flex min-h-9 w-full cursor-pointer items-center justify-between gap-3 border-b border-line px-3 text-left text-xs font-bold text-ink transition-colors last:border-b-0 hover:enabled:bg-ink/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-default disabled:opacity-60 ${TOUCH_TARGET}`}
    >
      <span className="truncate">{title}</span>
      <span className="flex-none text-brand-dark">{communityTexts().package.use}</span>
    </button>
  );
}

/** The page of a package: its moving preview, what it holds, actions and versions. It opens without an account. */
export function PackagePage({ owner, name, version, linkKey: givenKey }: PackagePageProps) {
  const t = communityTexts();
  const user = useCloud((s) => s.user);
  const account = user !== null && user !== undefined && user.kind !== 'guest';
  const openDoc = useCloud((s) => s.current);
  const openFile = useDoc((s) => s.file);
  const openLoading = useDoc((s) => s.loading);
  const hasOpen = openDoc !== undefined && openFile !== undefined && !openLoading;
  const sight = useInSight<HTMLDivElement>();
  const [data, setData] = useState<PackageVersion>();
  const [status, setStatus] = useState<LoadStatus | 'not-found'>('loading');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [versions, setVersions] = useState<VersionsState>({ status: 'loading', rows: [], error: '' });
  const [parsed, setParsed] = useState<Parsed>({});
  const [reports, setReports] = useState(false);
  const [remix, setRemix] = useState<PackageRemix | undefined>(undefined);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [actionError, setActionError] = useState('');
  const [answerText, setAnswerText] = useState('');
  const [answerBusy, setAnswerBusy] = useState(false);
  const [answerError, setAnswerError] = useState('');
  const [docs, setDocs] = useState<CloudDoc[]>([]);
  const [docsState, setDocsState] = useState<'none' | 'loading'>('none');
  const [docsError, setDocsError] = useState('');
  const [showAllDocs, setShowAllDocs] = useState(false);

  useEffect(() => {
    document.title = `${data?.package.title ?? `${owner}/${name}`} · Oak`;
  }, [data?.package.title, owner, name]);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    setError('');
    setData(undefined);
    setParsed({});
    setAnswerText('');
    setAnswerError('');
    const request = version === undefined ? packages.latest(owner, name, givenKey) : packages.version(owner, name, version, givenKey);
    request
      .then((answer) => {
        if (!alive) return;
        setData(answer);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof CloudError && err.status === 404) setStatus('not-found');
        else {
          setStatus('error');
          setError(errorText(err));
        }
      });
    return () => {
      alive = false;
    };
  }, [owner, name, version, givenKey, reload]);

  useEffect(() => {
    let alive = true;
    setVersions({ status: 'loading', rows: [], error: '' });
    packages
      .versions(owner, name, givenKey)
      .then((rows) => {
        if (alive) setVersions({ status: 'ready', rows, error: '' });
      })
      .catch((err: unknown) => {
        if (alive) setVersions({ status: 'error', rows: [], error: errorText(err) });
      });
    return () => {
      alive = false;
    };
  }, [owner, name, givenKey]);

  useEffect(() => {
    if (!data) return;
    try {
      const read = readPack(data.text);
      if ('errors' in read) setParsed({ error: read.errors.join('. ') });
      else setParsed({ pack: read.pack });
    } catch (err) {
      setParsed({ error: errorText(err) });
    }
  }, [data]);

  useEffect(() => {
    if (!account) {
      setDocs([]);
      setDocsState('none');
      setDocsError('');
      return;
    }
    let alive = true;
    setDocsState('loading');
    cloud
      .docs()
      .then((rows) => {
        if (alive) setDocs(rows.filter((row) => row.role === 'owner'));
      })
      .catch((err: unknown) => {
        if (alive) setDocsError(errorText(err));
      })
      .finally(() => {
        if (alive) setDocsState('none');
      });
    return () => {
      alive = false;
    };
  }, [account]);

  const nav = (
    <nav aria-label={t.nav.community} className="flex flex-wrap items-center justify-between gap-x-4 text-xs">
      <a href={PACKAGES_HASH} className={TEXT_LINK}>
        {t.nav.backToPackages}
      </a>
      {hasOpen && openDoc && (
        <a href={docHash(openDoc.id)} className={TEXT_LINK}>
          <span className="truncate">{t.nav.openDiagram(openDoc.title)}</span>
        </a>
      )}
    </nav>
  );

  if (status === 'loading') {
    return (
      <CommunityMain label={`${owner}/${name}`}>
        {nav}
        <p role="status" className="py-8 text-center text-xs text-muted">
          {t.package.loading}
        </p>
      </CommunityMain>
    );
  }

  if (status === 'not-found' || status === 'error' || !data) {
    return (
      <CommunityMain label={`${owner}/${name}`}>
        {nav}
        <div role="alert" className={`${EMPTY_BOX} flex flex-col items-center gap-2 ${status === 'error' ? 'text-risk' : ''}`}>
          <p>{status === 'not-found' ? t.package.notFound : t.package.loadFailed(error)}</p>
          {status === 'error' && <Button onClick={() => setReload((n) => n + 1)}>{t.common.retry}</Button>}
        </div>
      </CommunityMain>
    );
  }

  const summary = data.package;
  /** The one that the server gives is the one of now; the address can have an old one. */
  const linkKey = summary.level === 'link' ? (summary.linkKey ?? givenKey) : undefined;
  const copy = parsed.pack?.copy;
  const pack = parsed.pack;
  const remixAllowed = PACKAGE_LICENSES.some((license) => license === summary.license && license !== 'all-rights-reserved');
  const holds = copy
    ? PACKAGE_CONTENT_KEYS.map((key) => ({ key, names: entriesOf(copy[key]) })).filter(({ names }) => names.length > 0)
    : [];
  const remixable = account && copy !== undefined && remixAllowed;
  const docsToUse = docs.filter((doc) => !hasOpen || doc.id !== openDoc.id);
  const shownDocs = showAllDocs ? docsToUse : docsToUse.slice(0, SHORT_LIST);

  const toggleLike = async (): Promise<void> => {
    if (!account || busy) return;
    setBusy('like');
    setActionError('');
    try {
      const likes = await (summary.liked ? packages.unlike : packages.like)(owner, name, linkKey);
      setData((old) => (old ? { ...old, package: { ...old.package, ...likes } } : old));
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(undefined);
    }
  };

  const toggleFavourite = async (): Promise<void> => {
    if (!account || busy) return;
    setBusy('favourite');
    setActionError('');
    try {
      const favourite = !summary.favourite;
      await (favourite ? packages.favourite : packages.unfavourite)(owner, name, linkKey);
      setData((old) => (old ? { ...old, package: { ...old.package, favourite } } : old));
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(undefined);
    }
  };

  const share = (): void => {
    void copyWithNotice(shareLink(owner, name, data.version, linkKey), t.package.shareCopied);
  };

  const download = (): void => {
    saveBlob(new Blob([data.text], { type: 'text/plain;charset=utf-8' }), `${owner}-${name}-${data.version}.oakpack`);
  };

  const useInOpen = (targetTitle: string): void => {
    if (!pack) return;
    try {
      applyPackageToOpen(pack, owner, name, targetTitle, linkKey);
    } catch (err) {
      useUi.getState().notify(t.package.useFailed(errorText(err)), 'bad');
    }
  };

  const useInOther = (targetTitle: string, targetId: string): void => {
    if (!pack) return;
    queuePackageUse(targetId, pack, owner, name, targetTitle, linkKey);
    navigate(docHash(targetId));
  };

  const tryIt = (): void => {
    if (!pack || !openDoc) return;
    try {
      startPackageTry(openDoc.id, pack, summary.title || `${owner}/${name}`);
      navigate(docHash(openDoc.id));
    } catch (err) {
      useUi.getState().notify(t.package.tryFailed(errorText(err)), 'bad');
    }
  };

  const sendAnswer = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    const clean = answerText.trim();
    if (clean === '' || answerBusy) return;
    setAnswerBusy(true);
    setAnswerError('');
    try {
      const next = await packages.answer(owner, name, clean);
      setData(next);
      setAnswerText('');
      useUi.getState().notify(t.package.answerSent);
    } catch (err) {
      setAnswerError(errorText(err));
    } finally {
      setAnswerBusy(false);
    }
  };

  let basedOn: ReactNode = null;
  if (data.basedOn && PACKAGE_NAME.test(data.basedOn)) {
    const [byOwner, byName] = data.basedOn.split('/');
    if (byOwner && byName) {
      basedOn = (
        <a href={pkgHash(byOwner, byName)} className={TEXT_LINK}>
          {data.basedOn}
        </a>
      );
    }
  }

  const canUse = hasOpen || docsToUse.length > 0;
  const useNote = docsState === 'loading' ? t.common.loading : canUse ? undefined : t.package.useInEmpty;

  return (
    <CommunityMain label={summary.title}>
      {nav}

      <header className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-xl font-bold text-balance text-navy wrap-anywhere">{summary.title}</h1>
          {summary.official && <OfficialMark />}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted wrap-anywhere">
          <span className="font-mono">
            {summary.owner}/{summary.name}
          </span>
          <span>{t.card.by(summary.author)}</span>
          <span>{t.package.versionLabel(data.version)}</span>
          <span>
            {t.package.license}: {licenceName(summary.license)}
          </span>
          {basedOn && (
            <span>
              {t.package.basedOn} {basedOn}
            </span>
          )}
        </p>
        {summary.description && <p className="max-w-[70ch] text-sm leading-normal text-ink wrap-anywhere">{summary.description}</p>}
        {summary.kinds.length > 0 && (
          <ul aria-label={t.card.kindsLabel} className="flex flex-wrap gap-1">
            {summary.kinds.map((kind) => (
              <li key={kind} className={`${TAG} bg-white`}>
                {t.kinds[kind]}
              </li>
            ))}
          </ul>
        )}
      </header>

      {data.hidden && (
        <section role="alert" className="flex flex-col gap-2 rounded-md border border-[#ebbfcb] bg-risk-soft px-3 py-2.5 text-xs text-risk wrap-anywhere">
          <div>
            <b>{t.package.hiddenNotice}</b>
            <p className="mt-0.5">{t.package.hiddenReason(data.hidden.reason)}</p>
          </div>
          {data.hidden.answer !== null ? (
            <p className="text-ink">{t.package.answered(data.hidden.answer)}</p>
          ) : (
            <form onSubmit={(e) => void sendAnswer(e)} className="flex flex-col gap-1.5">
              <label htmlFor="pkganswer" className={CAPTION}>
                {t.package.answerLabel}
              </label>
              <div className="flex flex-wrap gap-1.5">
                <input
                  id="pkganswer"
                  type="text"
                  autoComplete="off"
                  maxLength={1000}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder={t.package.answerPlaceholder}
                  className={`${INPUT} min-w-40 flex-1`}
                />
                <Button type="submit" variant="primary" className="h-8 px-3" disabled={answerBusy || answerText.trim() === ''}>
                  {answerBusy ? t.package.answerSending : t.package.answerSubmit}
                </Button>
              </div>
              {answerError && (
                <p role="alert" className="text-xs text-risk">
                  {t.package.answerFailed(answerError)}
                </p>
              )}
            </form>
          )}
        </section>
      )}

      {data.version < data.latest && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 rounded-md border border-[#ebc9ae] bg-[#fbeadc] px-3 py-2 text-xs text-blue pointer-coarse:py-0.5">
          <span className="min-w-0 flex-1">{t.package.newerVersion(data.latest)}</span>
          <a href={pkgHash(owner, name, undefined, linkKey)} className={TEXT_LINK}>
            {t.package.openLatest}
          </a>
        </div>
      )}

      {/* On a phone: the preview, where to use it, and then what it holds. */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,1fr)] lg:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-3">
          <div ref={sight.ref} className="relative aspect-[16/10] w-full overflow-hidden rounded-md border border-line bg-canvas">
            {parsed.error ? (
              <p role="alert" className="absolute inset-0 grid place-items-center overflow-auto bg-white px-4 text-center text-xs text-risk wrap-anywhere">
                {parsed.error}
              </p>
            ) : (
              <PackagePreview
                copy={sight.seen ? copy : undefined}
                name={`${summary.owner}/${summary.name}`}
                animated={sight.playing}
                label={t.preview.label(summary.title)}
                className="absolute inset-0"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button active={summary.liked} aria-pressed={summary.liked} disabled={!account || busy !== undefined} onClick={() => void toggleLike()}>
              {t.package.like(summary.likes)}
            </Button>
            <Button active={summary.favourite} aria-pressed={summary.favourite} disabled={!account || busy !== undefined} onClick={() => void toggleFavourite()}>
              {t.package.favourite}
            </Button>
            <Button onClick={share}>{t.package.share}</Button>
            <Button onClick={download}>{t.package.download}</Button>
            <Button disabled={!remixable || busy !== undefined} aria-describedby={account && !remixAllowed ? 'remix-reason' : undefined} onClick={() => copy && setRemix({ summary, copy, linkKey })}>
              {t.package.makeVersion}
            </Button>
            {!summary.mine && (
              <Button variant="ghost" disabled={!account || busy !== undefined} onClick={() => setReports(true)}>
                {t.package.report}
              </Button>
            )}
          </div>
          {!account && user !== undefined && <NeedsAccount>{t.package.accountNeeded}</NeedsAccount>}
          {account && summary.level === 'link' && !summary.mine && !summary.favourite && (
            <p role="note" className="text-xs leading-normal text-muted">
              {t.package.keepForUpdates}
            </p>
          )}
          {account && !remixAllowed && (
            <p id="remix-reason" role="note" className="text-xs leading-normal text-muted">
              {t.package.remixNotAllowed}
            </p>
          )}
          {actionError && (
            <p role="alert" className="text-xs text-risk">
              {actionError}
            </p>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-5 lg:row-span-2">
          <Section title={t.package.useInTitle}>
            {canUse && (
              <div className={`overflow-hidden ${BOX}`}>
                <div className={showAllDocs ? 'max-h-[360px] overflow-auto' : ''}>
                  {hasOpen && openDoc && <UseRow title={t.package.useInOpen(openDoc.title)} disabled={!pack} onUse={() => useInOpen(openDoc.title)} />}
                  {shownDocs.map((doc) => (
                    <UseRow key={doc.id} title={doc.title} disabled={!pack} onUse={() => useInOther(doc.title, doc.id)} />
                  ))}
                </div>
              </div>
            )}
            {!showAllDocs && shownDocs.length < docsToUse.length && (
              <Button variant="ghost" className="self-start" onClick={() => setShowAllDocs(true)}>
                {t.package.useInMore(docsToUse.length - shownDocs.length)}
              </Button>
            )}
            {docsError ? (
              <p role="alert" className="text-xs leading-normal text-risk wrap-anywhere">
                {t.publish.diagramsFailed(docsError)}
              </p>
            ) : (
              useNote !== undefined && <p id="use-note" className="text-xs leading-normal text-muted">{useNote}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={tryIt} disabled={!hasOpen || !pack} aria-describedby={canUse ? 'try-note' : 'use-note'}>
                {t.package.try}
              </Button>
              {canUse && (
                <span id="try-note" className="min-w-0 flex-1 text-xs leading-normal text-muted">
                  {hasOpen ? t.package.tryNote : t.package.tryDisabled}
                </span>
              )}
            </div>
          </Section>

          <Section title={t.package.versions}>
            {versions.status === 'loading' && <p className="text-xs text-muted">{t.common.loading}</p>}
            {versions.status === 'error' && (
              <p role="alert" className="text-xs text-risk wrap-anywhere">
                {t.package.versionsFailed(versions.error)}
              </p>
            )}
            {versions.status === 'ready' && (
              <ul className={`flex max-h-[360px] flex-col overflow-auto ${BOX}`}>
                {(versions.rows.length > 0 ? versions.rows : [data]).map((row) => {
                  const current = row.version === data.version;
                  return (
                    <li key={row.version} className="flex flex-wrap items-center gap-x-2 border-b border-line px-3 py-1.5 last:border-b-0 pointer-coarse:py-0.5">
                      <a href={pkgHash(owner, name, row.version, linkKey)} aria-current={current ? 'page' : undefined} className={`text-xs ${current ? TEXT_LINK_HERE : TEXT_LINK}`}>
                        {t.package.versionLabel(row.version)}
                      </a>
                      {current && <span className={`${TAG} bg-soft`}>{t.package.currentVersion}</span>}
                      <span className="text-[11px] text-muted">{updatedLabel(row.createdAt)}</span>
                      {row.notes && <span className="w-full pb-1 text-xs leading-normal text-muted wrap-anywhere">{row.notes}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          {summary.mine && (
            <Section title={t.own.title}>
              <OwnPackage key={`${summary.owner}/${summary.name}/${summary.level}`} summary={summary} onChanged={setData} />
            </Section>
          )}
        </aside>

        <Section title={t.package.holdsTitle}>
          {parsed.pack === undefined ? null : holds.length === 0 ? (
            <p className={EMPTY_BOX}>{t.package.holdsEmpty}</p>
          ) : (
            <div className={`flex flex-col gap-2 p-3 ${BOX}`}>
              {holds.map(({ key, names }) => (
                <div key={key} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-2">
                  <span className="flex-none text-[11px] font-bold text-muted sm:w-28">{t.package.holds[key]}</span>
                  <ul className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {names.map((item) => (
                      <li key={item} className="max-w-full rounded-sm bg-soft px-1.5 py-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <ReportDialog open={reports} onClose={() => setReports(false)} package={summary} linkKey={linkKey} />
      <PublishDialog open={remix !== undefined} onClose={() => setRemix(undefined)} {...(remix ? { remix } : {})} />
    </CommunityMain>
  );
}
