import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CloudError } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { PACKAGE_KINDS, PACKAGE_LISTS, PACKAGE_ORDERS, packages, type PackageKind, type PackageList, type PackageOrder, type PackageSummary, type ReviewRow } from '../../api/packages';
import { useCloud } from '../cloud/state';
import { legalUrl } from '../cloud/route';
import { Button, TOUCH_TARGET } from '../ui/Button';
import { PILL, PILL_OFF, PILL_ON, PILL_TRACK } from '../ui/Segmented';
import { Glyph } from '../ui/Glyph';
import { Select } from '../ui/Select';
import { INPUT } from '../ui/TextInput';
import { BlockedAuthors } from './BlockedAuthors';
import { CommunityMain, EMPTY_BOX, NeedsAccount, TEXT_LINK } from './look';
import { PackageCard } from './PackageCard';
import { PublishDialog } from './PublishDialog';
import { ReviewList } from './ReviewList';
import { communityTexts } from '../../../../src/i18n/community.ts';
import type { LoadStatus } from './load-status';

interface ListState {
  status: LoadStatus;
  items: PackageSummary[];
  cursor: string | null | undefined;
  error: string;
}

interface ReviewState {
  status: 'hidden' | LoadStatus;
  rows: ReviewRow[];
  error: string;
}

const INITIAL_LIST: ListState = { status: 'loading', items: [], cursor: undefined, error: '' };
const SEARCH_WAIT_MS = 200;
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(230px,100%),1fr))] gap-3';
const WAITING_CARDS = Array.from({ length: 8 }, (_, index) => index);

/** Cards without a package while the list loads: what is under the filters keeps its place. */
function WaitingCards({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden className={GRID}>
        {WAITING_CARDS.map((index) => (
          <div key={index} className="animate-pulse rounded-md border border-line bg-white">
            <div className="aspect-[16/10] w-full rounded-t-[5px] border-b border-line bg-ink/4" />
            <div className="flex h-[104px] flex-col gap-2 px-3 pt-3">
              <div className="h-3 w-3/5 rounded-full bg-ink/8" />
              <div className="h-2.5 w-2/5 rounded-full bg-ink/6" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function isAccount(user: ReturnType<typeof useCloud.getState>['user']): boolean {
  return user !== undefined && user !== null && user.kind !== 'guest';
}

export function PackagesExplore() {
  const t = communityTexts();
  const user = useCloud((s) => s.user);
  const account = isAccount(user);
  const [list, setList] = useState<PackageList>('community');
  const canList = account || list === 'community';
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<PackageKind | undefined>(undefined);
  const [order, setOrder] = useState<PackageOrder>('likes');
  const [state, setState] = useState<ListState>(INITIAL_LIST);
  const [more, setMore] = useState({ busy: false, error: '' });
  const [reload, setReload] = useState(0);
  const [review, setReview] = useState<ReviewState>({ status: 'hidden', rows: [], error: '' });
  const [reviewReload, setReviewReload] = useState(0);
  const [showReview, setShowReview] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  /** Which search the list on screen is of: an answer of an older one is dropped. */
  const searched = useRef(0);

  useEffect(() => {
    document.title = `${t.explore.title} · Oak`;
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    searched.current++;
    setMore({ busy: false, error: '' });
    if (!canList) {
      setState({ status: 'ready', items: [], cursor: null, error: '' });
      return;
    }
    let alive = true;
    setState(INITIAL_LIST);
    packages
      .search({ list, ...(search ? { q: search } : {}), ...(kind ? { kind } : {}), order })
      .then((page) => {
        if (alive) setState({ status: 'ready', items: page.items, cursor: page.cursor, error: '' });
      })
      .catch((err: unknown) => {
        if (alive) setState({ status: 'error', items: [], cursor: null, error: errorText(err) });
      });
    return () => {
      alive = false;
    };
  }, [list, search, kind, order, canList, reload]);

  useEffect(() => {
    if (!account) {
      setReview({ status: 'hidden', rows: [], error: '' });
      setShowReview(false);
      return;
    }
    let alive = true;
    // After a decision the list stays while it is read again, with the reasons written for the other packages.
    setReview((old) => (old.status === 'ready' ? old : { ...old, status: 'loading', error: '' }));
    packages
      .review()
      .then((rows) => {
        if (alive) setReview({ status: 'ready', rows, error: '' });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof CloudError && (err.status === 403 || err.status === 404)) setReview({ status: 'hidden', rows: [], error: '' });
        else setReview({ status: 'error', rows: [], error: errorText(err) });
      });
    return () => {
      alive = false;
    };
  }, [account, reviewReload]);

  const loadMore = async (): Promise<void> => {
    if (state.cursor === null || state.cursor === undefined || more.busy) return;
    setMore({ busy: true, error: '' });
    const turn = searched.current;
    try {
      const page = await packages.search({ list, ...(search ? { q: search } : {}), ...(kind ? { kind } : {}), order, cursor: state.cursor });
      if (turn !== searched.current) return;
      setState((old) => ({ ...old, items: [...old.items, ...page.items], cursor: page.cursor }));
      setMore({ busy: false, error: '' });
    } catch (err) {
      if (turn === searched.current) setMore({ busy: false, error: t.explore.moreFailed(errorText(err)) });
    }
  };

  const pickList = (next: PackageList): void => {
    setList(next);
    setShowReview(false);
  };

  /** The arrows go from tab to tab, and only the chosen one is in the order of the Tab key. */
  const moveTab = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const at = step === undefined ? { Home: 0, End: PACKAGE_LISTS.length - 1 }[e.key] : (PACKAGE_LISTS.indexOf(list) + step + PACKAGE_LISTS.length) % PACKAGE_LISTS.length;
    const next = at === undefined ? undefined : PACKAGE_LISTS[at];
    if (next === undefined || at === undefined) return;
    e.preventDefault();
    pickList(next);
    const tab = e.currentTarget.parentElement?.children[at];
    if (tab instanceof HTMLElement) tab.focus();
  };

  const emptyText = (): string => {
    if (search) return t.explore.emptySearch(search);
    if (kind) return t.explore.emptyKind;
    return t.explore.empty[list];
  };

  const listLabel: Record<PackageList, string> = { community: t.lists.community, mine: t.lists.mine, team: t.lists.team, favourites: t.lists.favourites };
  const kindLabel: Record<PackageKind, string> = { styles: t.kinds.styles, effects: t.kinds.effects, transitions: t.kinds.transitions, templates: t.kinds.templates, icons: t.kinds.icons };
  const orderLabel: Record<PackageOrder, string> = { likes: t.orders.likes, newest: t.orders.newest, uses: t.orders.uses };

  const isReviewing = showReview && review.status === 'ready';

  return (
    <CommunityMain label={t.nav.community}>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-[220px] flex-1 flex-col gap-1">
            <h1 className="text-xl font-bold text-navy">{t.explore.title}</h1>
            <p className="text-xs leading-normal text-muted">{t.explore.subtitle}</p>
          </div>
          <Button variant="primary" className="h-8 px-3.5" disabled={!account} aria-describedby={!account && user !== undefined ? 'publish-reason' : undefined} onClick={() => setPublishOpen(true)}>
            {t.explore.publish}
          </Button>
        </div>
        {!account && user !== undefined && <NeedsAccount id="publish-reason">{t.explore.publishNeedsAccount}</NeedsAccount>}
      </header>

      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label={t.lists.label} className={`flex min-w-0 max-sm:w-full ${PILL_TRACK}`}>
            {PACKAGE_LISTS.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={!isReviewing && list === value}
                tabIndex={list === value ? 0 : -1}
                onClick={() => pickList(value)}
                onKeyDown={moveTab}
                className={`min-h-8 px-2 text-xs max-sm:flex-1 sm:px-4 ${PILL} ${TOUCH_TARGET} ${!isReviewing && list === value ? PILL_ON : PILL_OFF}`}
              >
                {listLabel[value]}
              </button>
            ))}
          </div>
          {review.status === 'ready' && (
            <Button active={isReviewing} aria-pressed={isReviewing} className="h-8 px-3" onClick={() => setShowReview((open) => !open)}>
              {t.explore.reportsButton(review.rows.length)}
            </Button>
          )}
        </div>
        {review.status === 'error' && (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-risk wrap-anywhere">
            {t.review.loadFailed(review.error)}
            <Button onClick={() => setReviewReload((n) => n + 1)}>{t.common.retry}</Button>
          </p>
        )}
        {!isReviewing && canList && (
          <section aria-label={t.explore.searchLabel} className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative w-full">
              <Glyph name="find" className="pointer-events-none absolute top-1/2 left-2.5 size-[18px] -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.explore.searchPlaceholder}
                aria-label={t.explore.searchLabel}
                autoComplete="off"
                className={`${INPUT} pl-9`}
              />
            </div>
            <div role="group" aria-label={t.explore.kindsLabel} className="flex min-w-0 flex-wrap gap-1.5">
              <Button active={kind === undefined} aria-pressed={kind === undefined} className="h-8 px-3" onClick={() => setKind(undefined)}>
                {t.kinds.all}
              </Button>
              {PACKAGE_KINDS.map((value) => (
                <Button key={value} active={kind === value} aria-pressed={kind === value} className="h-8 px-3" onClick={() => setKind(value)}>
                  {kindLabel[value]}
                </Button>
              ))}
            </div>
            <div className="w-full sm:w-[170px]">
              <Select
                label={t.orders.label}
                value={order}
                options={PACKAGE_ORDERS.map((value) => ({ value, label: orderLabel[value] }))}
                onChange={(value) => setOrder(PACKAGE_ORDERS.find((known) => known === value) ?? order)}
                className="py-1"
              />
            </div>
          </section>
        )}
      </div>

      {isReviewing && (
        <section aria-label={t.explore.reportsTitle} className="flex flex-col gap-3">
          <h2 className="text-sm font-bold text-navy">{t.explore.reportsTitle}</h2>
          <ReviewList rows={review.rows} onChanged={() => setReviewReload((n) => n + 1)} />
          <BlockedAuthors turn={reviewReload} />
        </section>
      )}

      {!isReviewing && !canList && (
        <div className={`${EMPTY_BOX} grid place-items-center`}>
          <NeedsAccount>{t.explore.guestsList}</NeedsAccount>
        </div>
      )}
      {!isReviewing && canList && (
        <>
          {state.status === 'loading' && <WaitingCards label={t.explore.loading} />}
          {state.status === 'error' && (
            <div role="alert" className="flex flex-col items-center gap-2 py-8 text-center text-xs text-risk wrap-anywhere">
              <p>{t.explore.loadFailed(state.error)}</p>
              <Button onClick={() => setReload((n) => n + 1)}>{t.common.retry}</Button>
            </div>
          )}
          {state.status === 'ready' && state.items.length === 0 && <p className={EMPTY_BOX}>{emptyText()}</p>}
          {state.status === 'ready' && state.items.length > 0 && (
            <>
              <ul aria-label={t.explore.title} className={GRID}>
                {state.items.map((item) => (
                  <PackageCard key={`${item.owner}/${item.name}/${item.version}`} item={item} onRemoved={() => setReload((n) => n + 1)} />
                ))}
              </ul>
              {more.error && (
                <p role="alert" className="text-center text-xs text-risk">
                  {more.error}
                </p>
              )}
              {state.cursor !== null && state.cursor !== undefined ? (
                <Button className="h-8 self-center px-3.5" disabled={more.busy} onClick={() => void loadMore()}>
                  {more.busy ? t.explore.loadingMore : t.explore.loadMore}
                </Button>
              ) : (
                <p role="status" className="text-center text-xs text-muted">
                  {t.explore.end}
                </p>
              )}
            </>
          )}
        </>
      )}

      <nav aria-label={t.nav.legal} className="flex flex-wrap gap-x-4 border-t border-line pt-3 text-xs">
        <a href={legalUrl('terms')} target="_blank" rel="noopener" className={TEXT_LINK}>
          {t.nav.terms}
        </a>
        <a href={legalUrl('privacy')} target="_blank" rel="noopener" className={TEXT_LINK}>
          {t.nav.privacy}
        </a>
      </nav>
      <PublishDialog open={publishOpen} onClose={() => setPublishOpen(false)} />
    </CommunityMain>
  );
}
