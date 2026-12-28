import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { cloud, isConnectionLost, type Connection, type ConnectorLink, type SendTarget } from '../../../api/cloud';
import { errorText } from '../../../api/errors';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { Button, buttonClass } from '../../ui/Button';
import { INPUT } from '../../ui/TextInput';
import { ConfirmRow } from '../ConfirmRow';
import { CopyBox } from '../CopyBox';
import { LIST, LIST_EMPTY } from '../listStyles';
import { LinkNotice, NOTE, PanelFrame, SiteFacts, SiteHeading, TextButton } from './PanelFrame';
import { Sketch } from './Sketch';
import { useKeptFocus } from './useKeptFocus';
import { pageName, sendErrorText, shortName } from './take';
import type { NotionConnection } from './useNotionConnection';

const t = connectorsTexts();
const s = t.send;
const confirmLabel = collabTexts().team.confirm;
const SEARCH_DELAY_MS = 300;
/** As much as the server reads of a search. */
const MAX_QUERY = 200;
const OFF = 'aria-disabled:cursor-default aria-disabled:opacity-50';

const connectedLabel = ({ workspace }: Connection): string => (workspace ? s.connectedTo(workspace) : s.connected);

interface Found {
  /** The search that this list answers. */
  query: string;
  list: SendTarget[];
  /** Oak sees no page at all, with any search. */
  none: boolean;
}

/** The last sending. The tab keeps it: it goes on, and it can fail, while the person looks at another place. */
export interface Sending {
  busy: boolean;
  error: string;
}

interface NotionSendProps {
  docId: string;
  title: string;
  compact: boolean;
  onBack: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  notion: Pick<NotionConnection, 'lost' | 'waiting' | 'wait' | 'close'>;
  connection: Connection;
  /** What the tab says to a screen reader. */
  status: string;
  /** «Copiar link», the same as in the other places. */
  copy: { label: string; busy: boolean; alert?: string; refused?: string; start: () => void; reset: () => void };
  link: ConnectorLink | undefined;
  onLink: (link: ConnectorLink) => void;
  onSeeLink: () => void;
  sending: Sending;
  onSending: (sending: Sending) => void;
  sentIds: readonly string[];
  onSent: (page: SendTarget) => void;
  picture: string | undefined;
  failed: boolean;
}

/** Sending the diagram to the end of a page of the person's Notion: connect, choose the page, send, confirm. */
export function NotionSend(props: NotionSendProps) {
  const { docId, title, compact, onBack, headingRef, notion, connection, status, copy, link, onLink, onSeeLink, onSending, sentIds, onSent, picture, failed } = props;
  const { busy: sending, error: sendError } = props.sending;
  const { lost, waiting, wait, close } = notion;
  const { connected } = connection;

  const [asking, setAsking] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState('');
  const [spoken, setSpoken] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const [pickedId, setPickedId] = useState<string | undefined>(undefined);
  const [sentPage, setSentPage] = useState<SendTarget | undefined>(undefined);

  const searchTurn = useRef(0);
  const typed = useRef(false);
  const wasConnected = useRef(connected);
  const searchRef = useRef<HTMLInputElement>(null);
  const connectRef = useRef<HTMLButtonElement>(null);
  const disconnectRef = useRef<HTMLButtonElement>(null);
  const frameRef = useKeptFocus<HTMLElement>(!connected ? connectRef : sentPage ? headingRef : searchRef);

  const picked = found?.list.find((item) => item.id === pickedId);

  const searchPages = useCallback(
    async (text: string): Promise<void> => {
      const turn = ++searchTurn.current;
      setSearching(true);
      setError('');
      try {
        const list = await cloud.targets('notion', text);
        if (turn !== searchTurn.current) return;
        setFound((prev) => ({ query: text, list, none: list.length === 0 && (text === '' || (prev?.none ?? false)) }));
        setPickedId((prev) => (list.some((item) => item.id === prev) ? prev : undefined));
        if (list.length > 0) wait(false);
      } catch (err) {
        if (turn !== searchTurn.current) return;
        setError(errorText(err));
        if (isConnectionLost(err)) close(true);
      }
      setSearching(false);
    },
    [wait, close],
  );

  // Each reading of the connection is a new object: coming back from Notion also reads the pages again.
  useEffect(() => {
    if (!connection.connected) return;
    const timer = setTimeout(() => void searchPages(query.trim()), typed.current ? SEARCH_DELAY_MS : 0);
    typed.current = false;
    return () => {
      clearTimeout(timer);
      searchTurn.current++;
    };
  }, [connection, query, searchPages]);

  useEffect(() => {
    if (wasConnected.current === connected) return;
    wasConnected.current = connected;
    setAsking(false);
    if (connected) {
      setError('');
      setSpoken(connectedLabel(connection));
      copy.reset();
      return;
    }
    // The search and the picked page stay for the next connection, unless the person disconnects.
    setSearching(false);
    setFound(undefined);
    setSentPage(undefined);
  }, [connected, connection, copy]);

  const clearErrors = (): void => {
    setError('');
    if (sendError) onSending({ busy: false, error: '' });
  };

  const cancelAsk = (): void => {
    setAsking(false);
    disconnectRef.current?.focus();
  };

  useEffect(() => {
    if (!asking) return;
    // Before the dialog hears it. The way back of a phone sends only `cancel`.
    const closeQuestion = (e: Event): void => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancelAsk();
    };
    document.addEventListener('keydown', closeQuestion, true);
    document.addEventListener('cancel', closeQuestion, true);
    return () => {
      document.removeEventListener('keydown', closeQuestion, true);
      document.removeEventListener('cancel', closeQuestion, true);
    };
  }, [asking]);

  const openNotion = (): void => {
    const opened = window.open(cloud.connectionUrl('notion'), '_blank') !== null;
    clearErrors();
    if (opened) wait(true);
    else setError(s.blocked);
  };

  const copyLink = (): void => {
    clearErrors();
    setSpoken('');
    copy.start();
  };

  const send = async (): Promise<void> => {
    if (!picked || sending) return;
    setError('');
    onSending({ busy: true, error: '' });
    try {
      onLink(await cloud.sendDoc(docId, 'notion', picked.id));
      onSent(picked);
      setSentPage(picked);
      setPickedId(undefined);
      onSending({ busy: false, error: '' });
    } catch (err) {
      onSending({ busy: false, error: sendErrorText(err) });
      if (isConnectionLost(err)) close(true);
    }
  };

  const disconnect = async (): Promise<void> => {
    setDisconnecting(true);
    try {
      await cloud.disconnect('notion');
      clearErrors();
      setQuery('');
      setPickedId(undefined);
      setSpoken(s.disconnected);
      close(false);
    } catch (err) {
      cancelAsk();
      setError(errorText(err));
    }
    setDisconnecting(false);
  };

  const heading = <SiteHeading site="notion" compact={compact} onBack={onBack} headingRef={headingRef} />;
  const waitingNote = waiting && (
    <p role="status" className={NOTE}>
      {s.waiting}
    </p>
  );
  const linkNotice = <LinkNotice exists={link !== undefined} first={s.publicRest} onSeeLink={onSeeLink} />;
  const frame = { frameRef, label: t.names.notion, status: spoken || status };

  if (!connected) {
    return (
      <PanelFrame
        {...frame}
        alert={error || sendError || copy.alert}
        notice={
          <>
            {linkNotice}
            {waitingNote}
          </>
        }
        actions={
          <>
            <Button key="copy" aria-disabled={copy.busy} onClick={copyLink}>
              {copy.label}
            </Button>
            <Button key="connect" ref={connectRef} variant="primary" onClick={openNotion}>
              {lost ? s.connectAgain : s.connect}
            </Button>
          </>
        }
      >
        {heading}
        <p className="text-xs leading-normal text-muted">{s.connectHow}</p>
        <Sketch site="notion" title={title} url={link?.url} picture={picture} failed={failed} />
        {copy.refused !== undefined && <CopyBox label={t.text} value={copy.refused} selectSignal={copy.refused} />}
        <SiteFacts gives="live" />
      </PanelFrame>
    );
  }

  const account = (
    <div className="flex items-center justify-between gap-2">
      <p className="min-w-0 flex-1 truncate text-xs text-navy">{connectedLabel(connection)}</p>
      <Button
        ref={disconnectRef}
        variant="ghost"
        className={OFF}
        aria-disabled={sending}
        onClick={() => {
          if (!sending) setAsking(true);
        }}
      >
        {s.disconnect}
      </Button>
    </div>
  );
  const question = asking && (
    <ConfirmRow label={confirmLabel} confirm={s.disconnectYes} busy={disconnecting} onCancel={cancelAsk} onConfirm={() => void disconnect()}>
      {s.disconnectAsk}
    </ConfirmRow>
  );

  if (sentPage) {
    const name = shortName(sentPage);
    return (
      <PanelFrame
        {...frame}
        status={undefined}
        question={question}
        alert={error}
        notice={<p className={NOTE}>{s.sentNote}</p>}
        actions={
          <>
            <Button key="another" onClick={() => setSentPage(undefined)}>
              {s.another}
            </Button>
            {sentPage.url && (
              <a key="open" href={sentPage.url} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', false, 'h-7 px-2.5')}>
                {s.open}
              </a>
            )}
          </>
        }
      >
        {heading}
        {account}
        <p role="status" className="text-xs font-bold leading-snug text-navy wrap-anywhere">
          {s.sent(name)}
        </p>
        <Sketch site="notion" title={name} url={link?.url} picture={picture} failed={failed} />
      </PanelFrame>
    );
  }

  const refresh = (): void => void searchPages(query.trim());
  const refreshLabel = searching ? s.searching : s.refresh;
  const isEmpty = found?.none ?? false;

  let message: ReactNode;
  if (isEmpty) {
    message = (
      <div className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs">
        <p className="font-bold text-navy">{s.emptyTitle}</p>
        <p className="pt-1 text-muted">{s.emptyText}</p>
      </div>
    );
  } else if (found ? found.list.length === 0 : !error) {
    message = <p className={`${LIST_EMPTY} wrap-anywhere`}>{searching || !found ? s.searching : s.noMatch(found.query)}</p>;
  }

  let target = s.pickOne;
  if (picked) target = sentIds.includes(picked.id) ? s.again(shortName(picked)) : s.target(shortName(picked));

  return (
    <PanelFrame
      {...frame}
      question={question}
      alert={error || sendError}
      notice={
        isEmpty ? (
          waitingNote
        ) : (
          <>
            <p aria-live="polite" className={`${NOTE} wrap-anywhere`}>
              {target}
            </p>
            {linkNotice}
          </>
        )
      }
      actions={
        isEmpty ? (
          <>
            <Button key="refresh" onClick={refresh}>
              {refreshLabel}
            </Button>
            <Button key="choose" variant="primary" onClick={openNotion}>
              {s.choosePages}
            </Button>
          </>
        ) : (
          <Button key="send" variant="primary" className={OFF} aria-disabled={!picked || sending} onClick={() => void send()}>
            {sending ? s.sending : s.send}
          </Button>
        )
      }
    >
      {heading}
      {account}
      <input
        ref={searchRef}
        type="search"
        value={query}
        maxLength={MAX_QUERY}
        onChange={(e) => {
          typed.current = true;
          setQuery(e.target.value);
        }}
        placeholder={s.search}
        aria-label={s.search}
        autoComplete="off"
        spellCheck={false}
        className={INPUT}
      />
      <div aria-live="polite" className="empty:-mt-3">
        {message}
      </div>
      {found && found.list.length > 0 && (
        <div role="radiogroup" aria-label={s.pages} aria-busy={searching} className={`${LIST} max-h-40 overflow-auto`}>
          {found.list.map((page) => (
            <label
              key={page.id}
              className="flex flex-none cursor-pointer items-center gap-2 border-b border-line px-2.5 py-1.5 text-xs text-ink last:border-b-0 hover:bg-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand pointer-coarse:min-h-11"
            >
              <input
                type="radio"
                name="notion-page"
                value={page.id}
                checked={page.id === pickedId}
                onChange={() => {
                  setPickedId(page.id);
                  if (!sending) clearErrors();
                }}
                className="size-4 flex-none accent-brand"
              />
              {page.icon && (
                <span aria-hidden="true" className="flex-none">
                  {page.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{pageName(page)}</span>
              {sentIds.includes(page.id) && <em className="flex-none text-[11px] not-italic text-muted">{s.alreadySent}</em>}
            </label>
          ))}
        </div>
      )}
      {!isEmpty && (
        <p className={NOTE}>
          {s.missing} <TextButton onClick={refresh}>{refreshLabel}</TextButton>
        </p>
      )}
    </PanelFrame>
  );
}
