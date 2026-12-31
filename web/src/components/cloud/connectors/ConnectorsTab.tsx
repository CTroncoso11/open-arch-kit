import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cloud, linkUrl, type ConnectorLink, type ConnectorSite } from '../../../api/cloud';
import { errorText } from '../../../api/errors';
import { copyExportPng } from '../../../export/actions';
import { copyText } from '../../../export/clipboard';
import { useExportPreview } from '../../../export/useExportPreview';
import { useDoc } from '../../../store/doc';
import { useMode } from '../../../sync/mode';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { Button, buttonClass, TOUCH_TARGET } from '../../ui/Button';
import { TAB_BODY } from '../listStyles';
import { CAPTION } from '../../ui/Field';
import { useCompact } from '../../ui/useCompact';
import { CopyBox } from '../CopyBox';
import { GoogleMark } from '../GoogleMark';
import { useCloud } from '../state';
import { NotionSend, type Sending } from './NotionSend';
import { LinkNotice, NOTE, PanelFrame, SiteFacts, SiteHeading } from './PanelFrame';
import { SiteMark } from './SiteMark';
import { Sketch } from './Sketch';
import { placesOf, rememberNotion, rememberPlace, rememberSent, usePlaces } from './places';
import { SITE_GROUPS, SITES, pasteText, pictureLine, takesLink, type Site, type SiteId } from './sites';
import { copySiteLink, downloadSvg, noOakText, oakOf } from './take';
import { newNoteUrl, noteText, PLUGIN_IN_APP, PLUGIN_ON_WEB } from './obsidian';
import { useKeptFocus } from './useKeptFocus';
import { useNotionConnection } from './useNotionConnection';

const t = connectorsTexts();
const FIRST_SITE: Site = { id: 'notion', group: 'live', gives: 'live' };
const COPIED_MS = 2000;

function Chevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 flex-none fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

type Action = 'link' | 'image' | 'svg' | 'line' | 'obsidian' | 'code';

/** What the last action of the chosen place left on the screen; choosing another place clears it. */
interface Outcome {
  busy?: Action;
  copied?: Action;
  alert?: string;
  /** The text that the clipboard refused: it shows selected, to copy it by hand. */
  refused?: string;
}

interface ConnectorsTabProps {
  docId: string;
  /** The place to open first, with its steps in sight. */
  startAt?: SiteId;
  /** Goes to the tab where the link can be copied again and revoked. */
  onSeeLink: () => void;
}

/** The places the diagram can go to, and what each one needs to paste or copy there. */
export function ConnectorsTab({ docId, startAt, onSeeLink }: ConnectorsTabProps) {
  const compact = useCompact();
  const file = useDoc((s) => s.file);
  const docText = useDoc((s) => s.text);
  const title = useCloud((s) => s.current?.title ?? '');
  const user = useCloud((s) => s.user?.id);
  const guest = useCloud((s) => s.user?.kind === 'guest');
  const local = useMode((m) => m.mode === 'local');
  const oak = useMemo(() => oakOf(file, docText), [file, docText]);
  const preview = useExportPreview(true, { format: 'svg', theme: 'light', background: 'transparent', scale: 1 });

  const notion = useNotionConnection(!guest && !local);
  const [sending, setSending] = useState<Sending>({ busy: false, error: '' });
  /** The pages that got the diagram since the panel opened, and the last one from before. */
  const [sentIds, setSentIds] = useState<string[]>(() => {
    const before = placesOf(usePlaces.getState().places, user ?? '').sent[docId];
    return before ? [before.id] : [];
  });

  const [site, setSite] = useState<Site>(() => SITES.find((item) => item.id === startAt) ?? FIRST_SITE);
  const [detail, setDetail] = useState(startAt !== undefined);
  const [link, setLink] = useState<ConnectorLink | undefined>(undefined);
  /** Why the links could not be read; then nobody knows whether there is one already. */
  const [linksError, setLinksError] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>({});
  const [opened, setOpened] = useState(false);
  /** What a screen reader hears when the place changes and the focus stays in the list. */
  const [spoken, setSpoken] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useKeptFocus<HTMLDivElement>(headingRef);
  const rowRef = useRef<HTMLButtonElement>(null);
  const movesFocus = useRef(false);
  const busyRef = useRef(false);
  /** Grows when the answers still on their way must change nothing: another place, or the tab closed. */
  const turnRef = useRef(0);

  const { busy, copied } = outcome;
  const id = site.id;

  useEffect(() => {
    let stale = false;
    setLinksError(undefined);
    cloud.links(docId).then(
      (all) => {
        const found = all.find((item) => item.sites);
        if (!stale && found?.sites) setLink({ token: found.token, url: linkUrl(found), sites: found.sites });
      },
      (err: unknown) => {
        if (!stale) setLinksError(errorText(err));
      },
    );
    return () => {
      stale = true;
    };
  }, [docId]);

  useEffect(
    () => () => {
      turnRef.current++;
    },
    [],
  );

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setOutcome({}), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!movesFocus.current) return;
    movesFocus.current = false;
    (detail ? headingRef : rowRef).current?.focus();
  }, [detail]);

  const isNotionOn = notion.connection?.connected;
  useEffect(() => {
    if (user && isNotionOn !== undefined) rememberNotion(user, isNotionOn);
  }, [user, isNotionOn]);

  const remember = (): void => {
    if (user) rememberPlace(user, id);
  };

  const leave = (): void => {
    turnRef.current++;
    busyRef.current = false;
    setOutcome({});
    setOpened(false);
  };

  const showDetail = (shown: boolean): void => {
    movesFocus.current = compact;
    setDetail(shown);
  };

  const pick = (next: Site): void => {
    if (next.id !== id) {
      leave();
      setSite(next);
      setSpoken(compact ? '' : t.chosen(t.names[next.id]));
    }
    if (compact) showDetail(true);
  };

  const back = (): void => {
    leave();
    showDetail(false);
  };

  /** Runs one action at a time, `work` inside the click that asks for it; its end is dropped when the person has left. */
  const attempt = async <T,>(action: Action, work: () => Promise<T>, done: (value: T) => void, failed: (err: unknown) => void): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    const turn = ++turnRef.current;
    setOutcome({ busy: action });
    let settle: () => void;
    try {
      const value = await work();
      settle = () => done(value);
    } catch (err) {
      settle = () => failed(err);
    }
    if (turn !== turnRef.current) return;
    busyRef.current = false;
    setOutcome({});
    settle();
  };

  const alertOf = (err: unknown): void => setOutcome({ alert: errorText(err) });
  const showRefused = (text: string): void => setOutcome({ alert: t.copyFailed, refused: text });
  const copy = (action: Action, text: string, done = (): void => setOutcome({ copied: action })): Promise<void> => attempt(action, () => copyText(text), done, () => showRefused(text));

  const copyLink = (place: ConnectorSite): void => {
    let made: ConnectorLink | undefined;
    void attempt(
      'link',
      () =>
        copySiteLink(docId, place, title, (link) => {
          made = link;
        }),
      () => {
        setLink(made);
        remember();
        setOutcome({ copied: 'link' });
      },
      (err) => {
        if (!made) return alertOf(err);
        setLink(made);
        showRefused(pasteText(place, made.url, title));
      },
    );
  };

  const copyImage = (): void => {
    void attempt('image', () => copyExportPng({ format: 'png', scale: 2, background: 'solid', theme: 'light' }), remember, alertOf);
  };

  const download = (): void => {
    if (!file) return setOutcome({ alert: panelTexts().export.noDocument });
    void attempt(
      'svg',
      () => downloadSvg(title),
      remember,
      (err) => setOutcome({ alert: panelTexts().export.failed(errorText(err)) }),
    );
  };

  const copyNote = (action: Action, done?: () => void): void => {
    if (oak === undefined) return setOutcome({ alert: noOakText(file) });
    void copy(action, noteText(oak), done);
  };

  const openObsidian = (): void =>
    copyNote('obsidian', () => {
      setOpened(true);
      remember();
      location.href = newNoteUrl(title);
    });

  const copyLabel = (action: Action, label: string): string => (copied === action ? t.copied : busy === action ? t.copying : label);
  const isBusy = busy !== undefined;
  const isLinkUnknown = linksError !== undefined && link === undefined && !guest;
  const alert = outcome.alert ?? (isLinkUnknown && takesLink(id) ? t.linksFailed(linksError) : undefined);

  let notice: ReactNode;
  let actions: ReactNode;
  if (takesLink(id)) {
    notice = guest ? (
      <>
        <p className={NOTE}>
          <strong className="font-bold text-navy">{t.guestStrong}</strong> {t.guest}
        </p>
        <a href={cloud.googleUrl} className={buttonClass('default', false, 'h-10 w-fit gap-2.5 px-3 text-[14px] font-bold')}>
          <GoogleMark />
          {t.signIn}
        </a>
      </>
    ) : (
      <LinkNotice exists={link !== undefined} first={isLinkUnknown ? '' : t.publicRest} onSeeLink={onSeeLink} />
    );
    actions = (
      <>
        {!guest && (
          <Button variant="primary" aria-disabled={isBusy} onClick={() => copyLink(id)}>
            {copyLabel('link', id === 'web' ? t.copyHtml : t.copyLink)}
          </Button>
        )}
        {site.group === 'link' && (
          <Button aria-disabled={isBusy} onClick={copyImage}>
            {copyLabel('image', t.copyImage)}
          </Button>
        )}
      </>
    );
  } else if (id === 'github') {
    const line = pictureLine(title);
    notice = <p className={NOTE}>{t.imageNote}</p>;
    actions = (
      <>
        <Button variant="primary" aria-disabled={isBusy} onClick={download}>
          {t.downloadSvg}
        </Button>
        <Button aria-disabled={isBusy} onClick={() => void copy('line', line)}>
          {copyLabel('line', t.copyLine)}
        </Button>
      </>
    );
  } else {
    notice = (
      <>
        <p className={NOTE}>{t.copyNote}</p>
        {opened && <p className="text-[11px] leading-snug text-navy">{t.opened}</p>}
        <p className={NOTE}>
          {t.noObsidian}{' '}
          <a href={PLUGIN_ON_WEB} onClick={remember} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center font-bold text-ink underline ${TOUCH_TARGET}`}>
            {t.pluginStore}
          </a>
        </p>
      </>
    );
    actions = (
      <>
        <Button variant="primary" aria-disabled={isBusy} onClick={openObsidian}>
          {copyLabel('obsidian', opened ? t.openAgain : t.openObsidian)}
        </Button>
        {opened && (
          <Button aria-disabled={isBusy} onClick={() => copyNote('code')}>
            {copyLabel('code', t.copyCode)}
          </Button>
        )}
        <a href={PLUGIN_IN_APP} onClick={remember} className={buttonClass('ghost', false, 'h-7 px-2.5')}>
          {t.installPlugin}
        </a>
      </>
    );
  }
  // The text of a link shows only when it must be copied by hand; the line for GitHub is one of its steps.
  const shownText = outcome.refused ?? (id === 'github' ? pictureLine(title) : undefined);
  const status = copied ? t.copied : spoken;

  return (
    <div ref={boxRef} className={`flex flex-col sm:flex-row ${TAB_BODY}`}>
      {(!compact || !detail) && (
        <nav aria-label={t.sites} className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto border-line px-4 py-3 sm:w-[190px] sm:flex-none sm:border-r">
          {SITE_GROUPS.map((group) => (
            <div key={group} className="flex flex-col gap-1">
              <h3 className={CAPTION}>{t.groups[group]}</h3>
              <ul className="flex flex-col gap-0.5">
                {SITES.filter((item) => item.group === group).map((item) => {
                  const active = !compact && item.id === id;
                  return (
                    <li key={item.id}>
                      <button
                        ref={item.id === id ? rowRef : undefined}
                        type="button"
                        aria-current={active || undefined}
                        onClick={() => pick(item)}
                        className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${TOUCH_TARGET} ${
                          active ? 'bg-soft font-bold text-navy' : 'text-blue hover:bg-soft'
                        }`}
                      >
                        <SiteMark site={item.id} />
                        <span className="min-w-0 flex-1 truncate">{t.names[item.id]}</span>
                        {compact && <Chevron />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      )}
      {(!compact || detail) &&
        (id === 'notion' && notion.connection ? (
          <NotionSend
            docId={docId}
            title={title}
            compact={compact}
            onBack={back}
            headingRef={headingRef}
            notion={notion}
            connection={notion.connection}
            status={status}
            copy={{
              label: copyLabel('link', t.copyLink),
              busy: isBusy,
              alert,
              refused: outcome.refused,
              start: () => copyLink('notion'),
              reset: leave,
            }}
            link={link}
            onLink={setLink}
            onSeeLink={onSeeLink}
            sending={sending}
            onSending={setSending}
            sentIds={sentIds}
            onSent={(page) => {
              setSentIds((prev) => [...prev, page.id]);
              if (user) rememberSent(user, docId, page);
            }}
            picture={preview.url}
            failed={Boolean(preview.error)}
          />
        ) : (
          <PanelFrame key={id} label={t.names[id]} alert={alert} status={status} notice={notice} actions={actions}>
            <SiteHeading site={id} compact={compact} onBack={back} headingRef={headingRef} />
            <p className="text-xs leading-normal text-muted">{t.how[id]}</p>
            {id === 'confluence' && <p className={`rounded-md border border-line bg-soft px-2.5 py-2 ${NOTE}`}>{t.confluenceNote}</p>}
            <Sketch site={id} title={title} url={link?.url} picture={preview.url} failed={Boolean(preview.error)} />
            {shownText !== undefined && <CopyBox label={t.text} value={shownText} selectSignal={outcome.refused} />}
            <SiteFacts gives={site.gives} />
          </PanelFrame>
        ))}
    </div>
  );
}
