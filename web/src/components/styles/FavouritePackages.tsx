import { useEffect, useRef, useState } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { errorText } from '../../api/errors';
import { packages, type PackageSummary } from '../../api/packages';
import { Button } from '../ui/Button';
import { bringPublished } from './use-package';

const texts = fourPanelTexts().packages;

interface Loaded {
  items: readonly PackageSummary[];
  /** Where the next ones start; null after the last. */
  cursor: string | null;
}

/** The packages that the person keeps in the community, to put them in the open file. */
export function FavouritePackages() {
  const [isOpen, setOpen] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ items: [], cursor: null });
  const [error, setError] = useState<string>();
  /** The package that is on its way to the file. */
  const [using, setUsing] = useState<string>();
  /** Grows with each load and when the list closes: an answer of an older turn is of no use. */
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  const load = async (cursor?: string): Promise<void> => {
    const mine = ++turn.current;
    setLoading(true);
    setError(undefined);
    try {
      const page = await packages.search({ list: 'favourites', order: 'newest', ...(cursor === undefined ? {} : { cursor }) });
      if (mine === turn.current) setLoaded((now) => ({ items: [...(cursor === undefined ? [] : now.items), ...page.items], cursor: page.cursor }));
    } catch (err) {
      if (mine === turn.current) setError(errorText(err));
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  };
  const toggle = (): void => {
    setOpen(!isOpen);
    if (!isOpen) return void load();
    turn.current++;
    setLoading(false);
  };
  const use = async (owner: string, name: string): Promise<void> => {
    setUsing(`${owner}/${name}`);
    await bringPublished(owner, name);
    setUsing(undefined);
  };
  const { items, cursor } = loaded;
  return (
    <>
      <Button aria-expanded={isOpen} onClick={toggle}>
        {texts.favourites}
      </Button>
      {isOpen && (
        <div aria-busy={isLoading} className="flex flex-col gap-1.5 text-xs text-ink">
          {items.length === 0 && error === undefined && <p className="m-0 text-muted">{isLoading ? texts.favouritesLoading : texts.favouritesEmpty}</p>}
          {error !== undefined && (
            <>
              <p role="alert" className="m-0 text-risk">
                {texts.favouritesFailed(error)}
              </p>
              <Button className="self-start" disabled={isLoading} onClick={() => void load(cursor ?? undefined)}>
                {texts.retry}
              </Button>
            </>
          )}
          <ul aria-label={texts.favourites} className="m-0 flex list-none flex-col gap-1 p-0">
            {items.map(({ owner, name, title, available }) => (
              <li key={`${owner}/${name}`} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {available && title} <span className="text-muted">{`${owner}/${name}`}</span>
                </span>
                {available ? (
                  <Button aria-label={texts.useNamed(title)} disabled={using !== undefined} onClick={() => void use(owner, name)}>
                    {texts.use}
                  </Button>
                ) : (
                  <span className="flex-none text-[11px] text-muted">{texts.gone}</span>
                )}
              </li>
            ))}
          </ul>
          {cursor !== null && error === undefined && (
            <Button className="self-start" disabled={isLoading} onClick={() => void load(cursor)}>
              {texts.moreFavourites}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
