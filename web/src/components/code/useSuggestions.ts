import { useCallback, useMemo, useState } from 'react';
import { menuAt } from 'oak-format/engine/analysis/menu-at.js';
import type { Menu, MenuAsked, MenuItem } from 'oak-format/engine/analysis/types.js';
import { useWorkspace } from '../../store/workspace';
import type { CodeMode } from './highlight';
import { jsonSuggestions } from './json-suggestions';
import { useBrands } from './useBrands';

interface Place {
  text: string;
  at: number;
}

/** What the person opened in the list, or looks for. It is for the word that starts at `from`. */
interface Level extends MenuAsked {
  from: number;
}

export interface SuggestionState {
  /** What fits at the caret, unless the person sent it away. */
  found: Menu | undefined;
  /** Someone is writing, or asked for the list, and the caret is still there. */
  isAsked: boolean;
  active: number;
  /** Which of the ways of the active one. */
  way: number;
  /** The person moved in the list, opened something of it or asked for it: Enter is for it also in an empty line. */
  isChosen: boolean;
  /** Something of the list is open, and `back` closes it. */
  isDeep: boolean;
  query: string;
  ask: (at: number, isManual?: boolean) => void;
  move: (by: number) => void;
  /** The pointer is over this one. */
  point: (index: number) => void;
  /** To another way of the active one. False when it has none, or before the first. */
  turn: (by: 1 | -1) => boolean;
  /** Shows what an item opens. */
  enter: (item: MenuItem) => void;
  /** To what was before `enter`. False when nothing was open. */
  back: () => boolean;
  /** Looks for this in place of what is written. */
  seek: (query: string) => void;
  /** Something was chosen: the next list starts from its beginning. */
  leave: () => void;
  /** Away with the list, until something else is written or the caret goes to another place than this one. */
  dismiss: (place: Place) => void;
  /** The caret went somewhere else: the list waits for the next letter. */
  rest: () => void;
}

/** Where someone wrote or asked for the list. */
interface Asked {
  at: number;
  isManual: boolean;
}

interface Picked {
  of: Menu;
  index: number;
  way?: number;
  /** Only the pointer went over it. */
  isPointed?: true;
}

/** `isManual`: the person asked for the list, which then also offers what to do with what is there. */
function menuIn(text: string, at: number, level: Level | undefined, isManual: boolean): Menu | undefined {
  const asked = level && menuAt(text, at, { ...level, isManual });
  return !level || (asked && asked.from !== level.from) ? menuAt(text, at, { isManual }) : asked;
}

/**
 * What can be written at the caret. `at` is undefined where nothing can: a selection, or a text that is only to read.
 * `isAlways`: the list is on screen also when nobody asked for it, as on a phone. Otherwise a caret that only moves does
 * not look for it: that reads the whole text.
 */
export function useSuggestions(text: string, at: number | undefined, mode: CodeMode, isAlways: boolean): SuggestionState {
  const vocab = useWorkspace((s) => s.vocab);
  const [lastAsked, setAsked] = useState<Asked>();
  const [away, setAway] = useState<Place>();
  const [picked, setPicked] = useState<Picked>();
  const [level, setLevel] = useState<Level>();

  const asked = lastAsked?.at === at ? lastAsked : undefined;
  const isManual = asked?.isManual === true;
  const isWanted = isAlways || asked !== undefined;

  const fits = useMemo((): Menu | undefined => {
    if (at === undefined || mode === 'plain' || !isWanted) return undefined;
    return mode === 'oak' ? menuIn(text, at, level, isManual) : jsonSuggestions(text, at, vocab);
  }, [text, at, mode, vocab, level, isManual, isWanted]);
  const brands = useBrands(fits?.brands, mode === 'oak' ? '"' : '');
  const isAway = away !== undefined && away.at === at && away.text === text;
  const found = useMemo((): Menu | undefined => {
    const items = fits ? [...fits.items, ...brands] : [];
    return fits && items.length > 0 && !isAway ? { ...fits, items } : undefined;
  }, [fits, brands, isAway]);
  const own = picked !== undefined && picked.of === found ? picked : undefined;
  const active = own?.index ?? 0;
  const item = found?.items[active];
  const way = own?.way ?? item?.way ?? 0;
  const isDeep = level !== undefined && found?.from === level.from && (level.action !== undefined || level.isWhole === true);

  const ask = useCallback((place: number, isManual = false): void => {
    setAsked({ at: place, isManual });
    setAway(undefined);
    if (isManual) setLevel(undefined);
  }, []);
  const leave = useCallback((): void => setLevel(undefined), []);
  const dismiss = useCallback((place: Place): void => {
    setAsked(undefined);
    setLevel(undefined);
    setAway(place);
  }, []);
  const rest = useCallback((): void => {
    setAsked(undefined);
    setLevel(undefined);
  }, []);
  const move = (by: number): void => {
    if (found) setPicked({ of: found, index: (active + by + found.items.length) % found.items.length });
  };
  const point = (index: number): void => {
    if (found && index !== active) setPicked({ of: found, index, isPointed: true });
  };
  const turn = (by: 1 | -1): boolean => {
    const next = way + by;
    if (!found || !item?.ways || next < 0) return false;
    if (next < item.ways.length) setPicked({ of: found, index: active, way: next });
    return true;
  };
  const enter = ({ into }: MenuItem): void => {
    if (!found || !into) return;
    const { from } = found;
    setLevel(into === 'all' ? { ...level, from, isWhole: true } : { from, action: into });
  };
  const back = (): boolean => {
    if (!isDeep) return false;
    const { from, action, isWhole } = level;
    setLevel(isWhole && action ? { from, action } : undefined);
    return true;
  };
  const seek = (query: string): void => {
    const { query: _old, ...rest } = level ?? { from: found?.from ?? at ?? 0 };
    setLevel(query === '' ? rest : { ...rest, query });
  };

  const isChosen = (own !== undefined && !own.isPointed) || isManual || isDeep;
  return { found, isAsked: asked !== undefined, active, way, isChosen, isDeep, query: level?.query ?? '', ask, move, point, turn, enter, back, seek, leave, dismiss, rest };
}
