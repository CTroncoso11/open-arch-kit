import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { cloud, CloudError, type Version } from '../../api/cloud';
import { VERSIONS_PAGE, type ReplacedVersion } from '../../../../src/cloud-api.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { errorText } from '../../api/errors';
import { runUi } from '../../commands/run';
import { usePreview } from '../../store/preview';
import { isCoarse, useUi } from '../../store/ui';
import { ErrorBanner } from '../canvas/CanvasOverlays';
import { startComparison, stopComparison } from '../canvas/version-diff';
import { VersionDiffBar } from '../canvas/version-diff-bar';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { useCompact } from '../ui/useCompact';
import { useKeptFocus } from './connectors/useKeptFocus';
import { ConfirmRow } from './ConfirmRow';
import { openCloudDialog } from './doc-actions';
import { useAction } from './useAction';
import { replaceQuestion, versionName } from './versions/content';
import { useContent } from './versions/useContent';
import { VersionDetail, type Question } from './versions/VersionDetail';
import { VersionList, VersionListLoading } from './versions/VersionList';

const t = collabTexts().versions;
const common = collabTexts().common;

interface VersionsPanelProps {
  open: boolean;
  onClose: () => void;
  docId: string;
  readOnly: boolean;
}

/**
 * Named and automatic versions of the document: save one, look at what it holds, compare it, restore it, delete it. A
 * restore is this tab's own edit of the shared document, so everyone sees it and undo here takes it back.
 */
export function VersionsPanel({ open, onClose, docId, readOnly }: VersionsPanelProps) {
  /** The version that the comparison on the canvas goes back to. */
  const compared = useRef<string | undefined>(undefined);
  const [startAt, setStartAt] = useState<string | undefined>(undefined);
  const escape = useRef<(() => boolean) | undefined>(undefined);
  const close = (): void => {
    setStartAt(undefined);
    onClose();
  };
  const compare = (version: Version, content: JsonObject, summary: string): void => {
    compared.current = version.id;
    startComparison(versionName(version), content, summary);
    close();
  };
  const back = (): void => {
    stopComparison();
    setStartAt(compared.current);
    openCloudDialog('versions');
  };
  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        labelledBy="verttl"
        onEscape={() => escape.current?.() ?? false}
        className="h-[min(620px,calc(100dvh-24px))] max-h-none w-[min(820px,calc(100vw-20px))] max-w-none overflow-hidden rounded-[18px]! border-0! shadow-isle! max-sm:h-[calc(100dvh-20px)]"
      >
        {open && <Versions key={docId} docId={docId} readOnly={readOnly} startAt={startAt} escape={escape} onClose={close} onCompare={compare} />}
      </Dialog>
      <VersionDiffBar onBack={back} />
    </>
  );
}

interface VersionsProps {
  docId: string;
  readOnly: boolean;
  startAt: string | undefined;
  /** What Escape does before it closes the panel. */
  escape: RefObject<(() => boolean) | undefined>;
  onClose: () => void;
  onCompare: (version: Version, content: JsonObject, summary: string) => void;
}

/** The list beside the version it shows; on a phone, one of them at a time. */
function Versions({ docId, readOnly, startAt, escape, onClose, onCompare }: VersionsProps) {
  const compact = useCompact();
  const [versions, setVersions] = useState<Version[] | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [hasOlder, setHasOlder] = useState(false);
  const [picked, setPicked] = useState(startAt);
  const [cameFrom, setCameFrom] = useState<string | undefined>(undefined);
  const [asking, setAsking] = useState<Question | undefined>(undefined);
  /** The versions that the save would delete, while it waits for the person to agree. */
  const [replacing, setReplacing] = useState<readonly ReplacedVersion[] | undefined>(undefined);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const listing = useAction();
  const changing = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useKeptFocus<HTMLDivElement>(title);
  const fatal = usePreview((s) => s.errorReason === 'missing' || s.errorReason === 'unsupported');

  const shown = versions?.find(({ id }) => id === picked) ?? (compact ? undefined : versions?.[0]);
  const { held, retry } = useContent(docId, shown?.id);
  const isDetail = compact && shown !== undefined;
  const isEmpty = versions?.length === 0;

  const load = useCallback(async (): Promise<void> => {
    setLoadError('');
    try {
      const page = await cloud.versions(docId);
      setVersions(page);
      setHasOlder(page.length === VERSIONS_PAGE);
    } catch (err) {
      setLoadError(errorText(err));
    }
  }, [docId]);

  useEffect(() => void load(), [load]);

  const show = (id: string | undefined): void => {
    setCameFrom(shown?.id);
    setPicked(id);
    setAsking(undefined);
    setReplacing(undefined);
    setNote('');
    listing.setError('');
    changing.setError('');
  };

  useEffect(() => {
    escape.current = () => {
      if (replacing) setReplacing(undefined);
      else if (asking) setAsking(undefined);
      else if (isDetail) show(undefined);
      else return false;
      return true;
    };
    return () => {
      escape.current = undefined;
    };
  });

  const save = (replace?: readonly ReplacedVersion[]): void => {
    if (listing.busy) return;
    setNote('');
    void listing.run(async () => {
      const saved = await cloud.saveVersion(docId, name.trim(), replace).catch((err: unknown) => {
        if (!(err instanceof CloudError && err.replaces)) throw err;
        setReplacing(err.replaces);
        return undefined;
      });
      if (!saved) return;
      const { id, same } = saved;
      setReplacing(undefined);
      if (same === undefined) {
        setName('');
        await load();
      }
      if (!compact) setPicked(id);
      setNote(same === undefined ? (replace ? t.savedReplacing : t.saved) : t.alreadySaved(same));
      if (isCoarse()) field.current?.blur();
    });
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    save();
  };

  const rename = (next: string): void => {
    setName(next);
    setReplacing(undefined);
  };

  const loadOlder = (): void => {
    void listing.run(async () => {
      const page = await cloud.versions(docId, versions?.at(-1)?.id);
      setVersions((now = []) => [...now, ...page]);
      setHasOlder(page.length === VERSIONS_PAGE);
    });
  };

  const remove = async (version: Version): Promise<void> => {
    const isGone = await changing.run(() => cloud.deleteVersion(docId, version.id));
    setAsking(undefined);
    if (!isGone) return;
    const at = versions?.findIndex(({ id }) => id === version.id) ?? -1;
    const rest = versions?.filter(({ id }) => id !== version.id);
    setVersions(rest);
    setPicked(compact ? undefined : (rest?.[at] ?? rest?.at(-1))?.id);
    setNote(t.removed);
  };

  const restore = (version: Version, content: JsonObject): void => {
    const { changed, refused } = runUi('replace', { doc: content });
    if (refused !== undefined || !changed) {
      setAsking(undefined);
      changing.setError(refused ?? t.restoreFailed);
      return;
    }
    useUi.getState().notify(t.restored(versionName(version)));
    onClose();
  };

  const nothing = (
    <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-8 pb-10 text-center">
      <Glyph name="versions" className="mb-1 size-8 text-muted" />
      <p className="text-[15px] font-bold text-navy">{t.none}</p>
      <p className="max-w-[42ch] text-[13px] leading-snug text-muted">{readOnly ? t.noneAuto : `${t.noneSave} ${t.noneAuto}`}</p>
    </div>
  );

  let list = <VersionListLoading />;
  if (loadError && !versions) {
    list = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 pb-10 text-center">
        <p role="alert" className="text-[13px] leading-snug text-risk">
          {loadError}
        </p>
        <Button onClick={() => void load()}>{common.retry}</Button>
      </div>
    );
  } else if (isEmpty) list = compact ? nothing : <div className="flex-1" />;
  else if (versions) {
    list = <VersionList versions={versions} shown={shown?.id} compact={compact} comingFrom={compact ? cameFrom : undefined} onPick={show} onOlder={hasOlder ? loadOlder : undefined} busy={listing.busy} />;
  }

  return (
    <div ref={box} className="flex h-full flex-col">
      <header className="flex flex-none items-center gap-1 border-b border-line py-2.5 pr-3 pl-4 has-[[data-back]]:pl-2">
        {isDetail && (
          <IconButton data-back label={t.back} variant="ghost" onClick={() => show(undefined)}>
            <Glyph name="left" className="size-4.5" />
          </IconButton>
        )}
        <h2 id="verttl" ref={title} tabIndex={-1} data-autofocus className="min-w-0 flex-1 truncate text-[15px] font-bold text-navy outline-none">
          {isDetail ? versionName(shown) : t.title}
        </h2>
        <IconButton label={common.close} variant="ghost" onClick={onClose}>
          <Glyph name="close" className="size-4" />
        </IconButton>
      </header>
      {fatal && (
        <div className="relative h-16 flex-none">
          <ErrorBanner />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {!isDetail && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col border-line sm:w-[272px] sm:flex-none sm:border-r">
            {!readOnly && (
              <form onSubmit={submit} className="flex flex-none flex-col gap-1.5 px-4 pt-3 pb-1.5">
                <label htmlFor="vername" className="text-xs text-muted">
                  {t.name}
                </label>
                <div className="flex gap-1.5">
                  <input id="vername" ref={field} required maxLength={120} autoComplete="off" enterKeyHint="done" placeholder={t.namePlaceholder} value={name} onChange={(e) => rename(e.target.value)} className={`${INPUT} h-8 flex-1`} />
                  <Button type="submit" variant="primary" className="h-8! flex-none" disabled={listing.busy || !name.trim()}>
                    {t.save}
                  </Button>
                </div>
              </form>
            )}
            {replacing && (
              <div className="flex-none px-4 py-1.5">
                <ConfirmRow label={t.confirmReplace} confirm={t.yesReplace} danger busy={listing.busy} onCancel={() => setReplacing(undefined)} onConfirm={() => save(replacing)}>
                  {replaceQuestion(replacing)}
                </ConfirmRow>
              </div>
            )}
            {listing.error && (
              <p role="alert" className="flex-none px-4 py-1 text-xs leading-snug text-risk">
                {listing.error}
              </p>
            )}
            <p role="status" className={`flex-none text-xs leading-snug text-ink ${note ? 'px-4 py-1' : ''}`}>
              {note}
            </p>
            {list}
          </div>
        )}
        {shown ? (
          <VersionDetail
            key={shown.id}
            version={shown}
            held={held}
            onRetry={retry}
            compact={compact}
            readOnly={readOnly}
            busy={changing.busy}
            error={changing.error}
            asking={asking}
            onAsk={setAsking}
            onRemove={() => void remove(shown)}
            onRestore={(content) => restore(shown, content)}
            onCompare={(content, summary) => onCompare(shown, content, summary)}
          />
        ) : (
          !compact && (isEmpty ? nothing : <div className="flex-1" />)
        )}
      </div>
    </div>
  );
}
