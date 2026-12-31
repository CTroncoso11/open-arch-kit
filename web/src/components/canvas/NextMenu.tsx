import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { TechEntry } from '../../api/schemas';
import {
  catalogEntry,
  catalogFor,
  catalogSections,
  createsContainer,
  entryForItem,
  matchesSearch,
  searchCatalog,
  type CatalogEntry,
  type JsonObject,
  type PaletteItem,
  type PaletteKind,
  type VisualKind,
} from '../../../../src/model/index.ts';
import { itemKey, rankNext, type NextRanking } from '../../../../src/model/edit/next-shapes.ts';
import { itemLike } from '../../../../src/model/edit/quick-add.ts';
import { graphKind, nodeIds } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { isPartKind } from '../../spec/parts';
import { useShareDraft } from '../../hooks/useShareDraft';
import { useParsedDoc } from '../../store/doc';
import { currentInsets } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { CatalogThumb } from '../shell/CatalogThumb';
import { TechIcon } from '../shell/palette-items';
import type { ScreenRect } from './InlineTextEditor';
import { NextIcon } from './next-icons';
import { chooseNext, closeNextMenu, useNextMenu, type NextMenu as Menu } from './next-menu';
import { activeCanvas } from './registry';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

const TILES = 4;
const GAP = 10;
const EDGE = 8;
const MORE_TECH = 24;
const NO_TECH: readonly TechEntry[] = [];
const COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-navy';

interface Choice {
  item: PaletteItem;
  label: string;
  visual: ReactNode;
}

const isStart = (i: PaletteItem): boolean => (i.type === 'flow' || i.type === 'state') && i.shape === 'start';
const isStartEvent = (entry: CatalogEntry): boolean => entry.match.kind === 'bpmn-event' && typeof entry.match.marker === 'string' && entry.match.marker.startsWith('start');
const offered = (i: PaletteItem): boolean => i.type !== 'part' && !createsContainer(i) && !isStart(i) && !(i.type === 'state' && i.shape === 'composite');
const offeredEntry = (entry: CatalogEntry): boolean => offered(entry.item) && !isStartEvent(entry) && entry.geometry !== 'line';

/** What usually follows a free shape, after one more like it and the likely elements of the diagram. */
const FREE_NEXT: readonly PaletteItem[] = ['gen-rounded', 'gen-ellipse', 'gen-diamond', 'gen-text'].map((id) => ({ type: 'shape', id }));

function afterShape(doc: JsonObject, kind: VisualKind | undefined, id: string): PaletteItem[] {
  const own = itemLike(doc, id);
  const likely = kind ? (rankNext(doc, id, candidates(kind))?.order.slice(0, 2) ?? []) : [];
  const all = [...(own ? [own] : []), ...likely, ...FREE_NEXT];
  return all.filter((item, i) => all.findIndex((o) => itemKey(o) === itemKey(item)) === i);
}

const menuKind = (doc: JsonObject | undefined): PaletteKind | undefined => {
  const type = typeof doc?.type === 'string' ? doc.type : undefined;
  return doc && (graphKind(doc) ?? (isPartKind(type) ? type : undefined));
};

const inBrand = (doc: JsonObject | undefined): boolean => doc?.iconColor === 'brand';

function describe(kind: PaletteKind, item: PaletteItem, tech: readonly TechEntry[], brand: boolean): Choice {
  if (item.type === 'tech') {
    const t = tech.find((e) => e.key === item.key);
    return { item, label: t?.title ?? item.title, visual: <TechIcon tech={t} brand={brand} /> };
  }
  if (item.type === 'icon') return { item, label: item.title, visual: <NextIcon kind="box" /> };
  const entry = item.type === 'shape' ? catalogEntry(item.id) : isPartKind(kind) ? undefined : entryForItem(kind, item);
  return entry ? { item, label: entry.label, visual: <CatalogThumb entry={entry} /> } : { item, label: item.type, visual: <NextIcon kind="box" /> };
}

/** The usual next steps of each diagram, before the drawing itself says what is common in it. */
const USUAL: Record<VisualKind, readonly string[]> = {
  flow: ['flow-process', 'flow-decision', 'flow-end', 'flow-note'],
  architecture: ['arch-box'],
  er: ['er-entity'],
  class: ['uml-class', 'uml-interface'],
  state: ['state-state', 'state-choice', 'state-end'],
};

function candidates(kind: VisualKind): PaletteItem[] {
  const seen = new Set<string>();
  const out: PaletteItem[] = [];
  const usual = USUAL[kind].flatMap((id) => catalogEntry(id) ?? []);
  for (const entry of [...usual, ...catalogFor(kind)]) {
    if (!offeredEntry(entry)) continue;
    const key = itemKey(entry.item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry.item);
  }
  return out;
}

/** The prediction is worth saying only when it is not just "one more like this" and rests on real counts. */
const informs = (r: NextRanking, tiles: number): boolean => tiles > 1 && !r.sameAsSource && (r.reason === 'after' || r.reason === 'common');

function reasonText(r: NextRanking, own: string | undefined, likely: string | undefined): string {
  return r.reason === 'after'
    ? canvasTexts().nextMenu.after(own, likely, r.count, r.of)
    : canvasTexts().nextMenu.common(likely, r.count, r.of);
}

const provider = (key: string): string => key.split(/[.\-/]/)[0] ?? key;

/** The source node's tech first, then techs from the providers and categories this diagram already uses. */
function rankTech(tech: readonly TechEntry[], doc: JsonObject | undefined, from: string): TechEntry[] {
  const own = doc ? itemLike(doc, from) : undefined;
  const first = own?.type === 'tech' ? own.key : undefined;
  const used = new Set(
    (doc ? nodeIds(doc) : []).flatMap((id) => {
      const it = doc ? itemLike(doc, id) : undefined;
      return it?.type === 'tech' ? [it.key] : [];
    }),
  );
  const providers = new Set([...used].map(provider));
  const categories = new Set(tech.filter((t) => used.has(t.key)).map((t) => t.category));
  const weight = (t: TechEntry): number => (t.key === first ? 4 : 0) + (providers.has(provider(t.key)) ? 2 : 0) + (categories.has(t.category) ? 1 : 0);
  return tech
    .map((t, i) => ({ t, i }))
    .sort((a, b) => weight(b.t) - weight(a.t) || a.i - b.i)
    .map(({ t }) => t);
}

interface Spot {
  left: number;
  top: number;
}

type Way = 'below' | 'above' | 'right' | 'left' | 'dock-bottom' | 'dock-top';

interface Frame {
  w: number;
  h: number;
  /** The part of the canvas that nothing covers: where it starts and its size. */
  x: number;
  y: number;
  pw: number;
  ph: number;
}

/** Shift that brings [start, end] inside [EDGE, size − EDGE]; undefined when it is longer than that. */
function shiftInto(start: number, end: number, size: number): number | undefined {
  if (end - start > size - 2 * EDGE) return undefined;
  if (start < EDGE) return EDGE - start;
  return end > size - EDGE ? size - EDGE - end : 0;
}

const clamp = (v: number, max: number): number => Math.max(EDGE, Math.min(v, max - EDGE));

const moved = (r: ScreenRect, p: Spot): ScreenRect => ({ ...r, left: r.left + p.left, top: r.top + p.top });

/** The same rectangle counted from the corner of the free area. */
const inFrame = (r: ScreenRect, f: Frame): ScreenRect => moved(r, { left: -f.x, top: -f.y });

/** Where the menu goes for a way: beside `a` (node and ghost), or docked at a canvas edge under or over `node`. */
function spotFor(way: Way, around: ScreenRect, source: ScreenRect, f: Frame): Spot {
  const a = inFrame(around, f);
  const node = inFrame(source, f);
  const raw: Spot =
    way === 'below'
      ? { left: a.left, top: a.top + a.height + GAP }
      : way === 'above'
        ? { left: a.left, top: a.top - GAP - f.h }
        : way === 'right'
          ? { left: a.left + a.width + GAP, top: a.top }
          : way === 'left'
            ? { left: a.left - GAP - f.w, top: a.top }
            : { left: node.left + node.width / 2 - f.w / 2, top: way === 'dock-bottom' ? f.ph - EDGE - f.h : EDGE };
  return { left: f.x + clamp(raw.left, f.pw - f.w), top: f.y + clamp(raw.top, f.ph - f.h) };
}

/**
 * Beside the node and its ghost, never over them: below, above, right or left (right and left first for a top/bottom "+").
 * The first side with room wins, else the one needing the shortest pan of the view. When no side can fit, the menu docks at
 * the canvas edge away from the node and the view pans so the node stays visible beside it.
 */
function chooseWay(menu: Menu, f: Frame): { way: Way; pan: Spot } {
  const a = inFrame(menu.around, f);
  const ways: Way[] = menu.side === 'left' || menu.side === 'right' ? ['below', 'above', 'right', 'left'] : ['right', 'left', 'below', 'above'];
  const options = ways.flatMap((way) => {
    const stacked = way === 'below' || way === 'above';
    const main = stacked
      ? shiftInto(way === 'below' ? a.top : a.top - GAP - f.h, way === 'below' ? a.top + a.height + GAP + f.h : a.top + a.height, f.ph)
      : shiftInto(way === 'right' ? a.left : a.left - GAP - f.w, way === 'right' ? a.left + a.width + GAP + f.w : a.left + a.width, f.pw);
    const cross = stacked ? shiftInto(a.left, a.left + a.width, f.pw) : shiftInto(a.top, a.top + a.height, f.ph);
    if (main === undefined) return [];
    return [{ way, pan: stacked ? { left: cross ?? 0, top: main } : { left: main, top: cross ?? 0 }, cost: Math.abs(main) }];
  });
  const best = options.find((o) => o.cost === 0) ?? options.reduce<(typeof options)[number] | undefined>((b, o) => (!b || o.cost < b.cost ? o : b), undefined);
  if (best) return { way: best.way, pan: best.pan };
  const n = inFrame(menu.node, f);
  const way: Way = n.top + n.height / 2 < f.ph / 2 ? 'dock-bottom' : 'dock-top';
  const [lo, hi] = way === 'dock-bottom' ? [0, f.ph - f.h - GAP] : [f.h + GAP, f.ph];
  const dy = shiftInto(n.top - lo, n.top + n.height - lo, hi - lo) ?? 0;
  return { way, pan: { left: shiftInto(n.left, n.left + n.width, f.pw) ?? 0, top: dy } };
}

function Tile({ choice, likely, picked, onPick }: { choice: Choice; likely: boolean; picked: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      title={choice.label}
      aria-pressed={picked}
      aria-label={likely ? canvasTexts().nextMenu.probableChoice(choice.label) : choice.label}
      className={`relative flex min-h-[64px] min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-1.5 transition-colors duration-100 ${FOCUS} ${
        picked ? 'border-navy bg-soft ring-1 ring-bar' : 'border-line hover:border-steel hover:bg-soft'
      }`}
    >
      {likely && (
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-navy px-1.5 text-[11px] leading-4 font-bold text-white">{canvasTexts().nextMenu.probable}</span>
      )}
      <span className={picked ? 'text-navy' : 'text-blue'}>{choice.visual}</span>
      <span className="line-clamp-2 w-full text-center text-[10px] leading-[1.15] font-semibold break-words text-ink">{choice.label}</span>
    </button>
  );
}

const ROW = 'flex w-full items-center gap-2.5 rounded-md px-2 py-[7px] text-left text-[13px] text-ink';

interface CatalogChoice {
  label: string;
  entries: CatalogEntry[];
}

function moreCatalog(kind: PaletteKind, query: string, exclude: ReadonlySet<string>): CatalogChoice[] {
  const matches = query ? new Set(searchCatalog(kind, query).map((e) => e.id)) : undefined;
  const seen = new Set<string>();
  return catalogSections(kind).flatMap((section) => {
    const entries = section.entries.filter((e) => {
      const key = itemKey(e.item);
      if (!offeredEntry(e) || exclude.has(key) || seen.has(key) || (matches && !matches.has(e.id))) return false;
      seen.add(key);
      return true;
    });
    return entries.length > 0 ? [{ label: section.label, entries }] : [];
  });
}

/** `ranked` is the order of `rankTech`, or none for a diagram without technologies. */
function moreTech(kind: PaletteKind, tech: readonly TechEntry[], doc: JsonObject | undefined, ranked: readonly TechEntry[], query: string): Choice[] {
  return ranked
    .filter((t) => matchesSearch(`${t.key} ${t.title} ${t.category}`, query))
    .slice(0, MORE_TECH)
    .map((t) => describe(kind, { type: 'tech', key: t.key, title: t.title }, tech, inBrand(doc)));
}

const hasMore = (kind: PaletteKind, tech: readonly TechEntry[], exclude: ReadonlySet<string>): boolean => (kind === 'architecture' && tech.length > 0) || moreCatalog(kind, '', exclude).length > 0;

interface MoreProps {
  kind: PaletteKind;
  tech: readonly TechEntry[];
  doc: JsonObject | undefined;
  from: string;
  text: string;
  exclude: ReadonlySet<string>;
}

function MoreShapes({ kind, tech, doc, from, text, exclude }: MoreProps) {
  // It asks what each box of the diagram is: too much for each key.
  const ranked = useMemo(() => (kind === 'architecture' ? rankTech(tech, doc, from) : []), [kind, tech, doc, from]);
  const [query, setQuery] = useState(() => {
    const typed = text.trim();
    return kind === 'architecture' && typed && (moreCatalog(kind, typed, exclude).length > 0 || moreTech(kind, tech, doc, ranked, typed).length > 0) ? typed : '';
  });
  const sections = moreCatalog(kind, query, exclude);
  const techChoices = moreTech(kind, tech, doc, ranked, query);
  const first = sections[0]?.entries[0];
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (query) setQuery('');
      else closeNextMenu(true);
    } else if (e.key === 'Enter') {
      const item = first?.item ?? techChoices[0]?.item;
      if (!item) return;
      e.preventDefault();
      chooseNext(item, text);
    }
  };
  const empty = sections.length === 0 && techChoices.length === 0;
  return (
    <div className="flex flex-col gap-1.5 px-0.5 pt-1 pb-0.5">
      {kind === 'architecture' && (
        <input
          aria-label={canvasTexts().nextMenu.searchTech}
          placeholder={canvasTexts().nextMenu.searchTechPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          className="rounded-md border border-line bg-white px-2 py-1 text-xs text-ink outline-none placeholder:text-muted focus:border-navy"
        />
      )}
      {sections.map((section) => (
        <section key={section.label} aria-label={section.label} className="flex flex-col gap-1">
          <h3 className="px-1 pt-1 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{section.label}</h3>
          <div className="grid grid-cols-2 gap-1">
            {section.entries.map((entry) => (
              <button
                key={itemKey(entry.item)}
                type="button"
                title={entry.label}
                aria-label={entry.label}
                onClick={() => chooseNext(entry.item, text)}
                className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-soft ${FOCUS}`}
              >
                <span className="text-blue">
                  <CatalogThumb entry={entry} className="h-6 w-9" />
                </span>
                <span className="line-clamp-2 min-w-0 text-[11px] leading-[1.15] break-words text-ink">{entry.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {techChoices.length > 0 && (
        <div className="grid grid-cols-2 gap-1">
          {techChoices.map((c) => (
            <button
              key={itemKey(c.item)}
              type="button"
              title={c.label}
              aria-label={c.label}
              onClick={() => chooseNext(c.item, text)}
              className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-soft ${FOCUS}`}
            >
              <span className="text-blue">{c.visual}</span>
              <span className="line-clamp-2 min-w-0 text-[11px] leading-[1.15] break-words text-ink">{c.label}</span>
            </button>
          ))}
        </div>
      )}
      {empty && <p className="col-span-2 px-2 py-1 text-xs text-muted">{kind === 'architecture' ? canvasTexts().nextMenu.noShapeOrTech(query.trim()) : canvasTexts().nextMenu.noShape(query.trim())}</p>}
    </div>
  );
}

function MenuBody({ menu }: { menu: Menu }) {
  const doc = useParsedDoc();
  const tech = useWorkspace((s) => s.vocab?.tech) ?? NO_TECH;
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const placed = useRef<{ way: Way; frame: Frame }>(undefined);
  const isPressed = useRef(false);
  const [shown, setShown] = useState(false);
  const [text, setText] = useState('');
  const [pick, setPick] = useState(0);
  const [more, setMore] = useState(false);
  useShareDraft(text, text ? menu.ghost : undefined);

  const kind = menuKind(doc);
  const graph = doc ? graphKind(doc) : undefined;
  const free = doc !== undefined && findShape(doc, menu.id) !== undefined;
  const ranked = useMemo(() => (doc && graph && !free ? rankNext(doc, menu.id, candidates(graph)) : undefined), [doc, graph, free, menu.id]);
  const items = doc && free ? afterShape(doc, graph, menu.id) : (ranked?.order ?? []);
  const tiles = kind ? items.slice(0, TILES).map((i) => describe(kind, i, tech, inBrand(doc))) : [];
  const own = doc && kind ? itemLike(doc, menu.id) : undefined;
  const tileKeys = new Set(tiles.map((c) => itemKey(c.item)));
  const showMore = kind !== undefined && hasMore(kind, tech, tileKeys);

  useLayoutEffect(() => {
    const el = ref.current;
    const current = useNextMenu.getState().menu;
    if (!el || !current) return;
    const parent = el.offsetParent;
    const { top, right, bottom, left } = currentInsets();
    const pw = (parent?.clientWidth ?? window.innerWidth) - left - right;
    const ph = (parent?.clientHeight ?? window.innerHeight) - top - bottom;
    el.style.maxHeight = `${Math.max(120, ph - 2 * EDGE)}px`;
    const frame: Frame = { w: el.offsetWidth, h: Math.min(el.offsetHeight, ph - 2 * EDGE), x: left, y: top, pw, ph };
    const keep = placed.current;
    const { way, pan } = keep && keep.frame.h >= frame.h ? { way: keep.way, pan: { left: 0, top: 0 } } : chooseWay(current, frame);
    placed.current = { way, frame };
    if (pan.left !== 0 || pan.top !== 0) activeCanvas()?.panBy?.(pan.left, pan.top);
    const spot = spotFor(way, moved(current.around, pan), moved(current.node, pan), frame);
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
    setShown(true);
  }, [more]);

  useEffect(
    () =>
      useNextMenu.subscribe((s) => {
        const el = ref.current;
        const p = placed.current;
        if (!el || !p || !s.menu || s.menu.serial !== menu.serial) return;
        const spot = spotFor(p.way, s.menu.around, s.menu.node, p.frame);
        el.style.left = `${spot.left}px`;
        el.style.top = `${spot.top}px`;
      }),
    [menu.serial],
  );

  useEffect(() => {
    if (!shown) return;
    if (menu.touch) ref.current?.focus({ preventScroll: true });
    else field.current?.focus({ preventScroll: true });
  }, [shown, menu.touch]);

  useEffect(() => {
    const away = (e: PointerEvent): void => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) closeNextMenu();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, []);

  if (!kind || tiles.length === 0) return null;
  const picked = tiles[Math.min(pick, tiles.length - 1)];
  const step = (d: number): void => setPick((p) => (p + d + tiles.length) % tiles.length);
  const say = ranked !== undefined && informs(ranked, tiles.length);

  const onFieldKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    const arrow = e.key === 'ArrowRight' || e.key === 'ArrowLeft';
    if (e.key === 'Enter' && picked) {
      e.preventDefault();
      chooseNext(picked.item, text);
    } else if (arrow && (text === '' || e.altKey)) {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    }
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onPointerDownCapture={() => {
        isPressed.current = true;
      }}
      onClickCapture={(e) => {
        // The click of the touch that opened the menu can land on it; keys and screen readers click with no detail.
        if (e.detail > 0 && !isPressed.current) e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        closeNextMenu(true);
      }}
      style={{ visibility: shown ? 'visible' : 'hidden' }}
      className="absolute top-0 left-0 z-20 w-72 animate-pop overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-2.5 shadow-[0_14px_34px_-10px_rgba(30,26,22,.35),0_2px_6px_rgba(30,26,22,.08)] outline-none"
    >
      <h2 id={titleId} className="mb-3 px-0.5 text-[13px] font-semibold text-navy">
        {canvasTexts().nextMenu.title}
      </h2>
      <div className={`grid gap-1.5 ${COLS[tiles.length] ?? 'grid-cols-4'}`}>
        {tiles.map((c, i) => (
          <Tile key={itemKey(c.item)} choice={c} likely={say && i === 0} picked={c === picked} onPick={() => chooseNext(c.item, text)} />
        ))}
      </div>
      {say && <p className="mt-2 px-0.5 text-xs leading-[1.45] text-muted">{reasonText(ranked, own && describe(kind, own, tech, inBrand(doc)).label, tiles[0]?.label)}</p>}
      <div className="mt-2 flex flex-col border-t border-line pt-1.5">
        <label className={`${ROW} cursor-text hover:bg-soft`} title={canvasTexts().nextMenu.enterHint}>
          <span className="text-navy" aria-hidden>
            {picked?.visual}
          </span>
          <input
            ref={field}
            aria-label={canvasTexts().nextMenu.stepName}
            aria-describedby={`${titleId}-will`}
            placeholder={canvasTexts().nextMenu.stepPlaceholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onFieldKey}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
          />
          <kbd className="rounded border border-line bg-soft px-1 font-mono text-[11px] leading-4 text-muted">Enter</kbd>
        </label>
        <span id={`${titleId}-will`} aria-live="polite" className="sr-only">
          {canvasTexts().nextMenu.willCreate(picked?.label)}
        </span>
        {showMore && (
          <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} className={`${ROW} cursor-pointer hover:bg-soft ${FOCUS}`}>
            <svg aria-hidden viewBox="0 0 16 16" className="size-4 flex-none fill-none stroke-muted stroke-[1.4]">
              <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
              <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
              <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
              <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
            </svg>
            <span className="flex-1">{more ? canvasTexts().nextMenu.fewerShapes : canvasTexts().nextMenu.moreShapes}</span>
          </button>
        )}
        {more && <MoreShapes kind={kind} tech={tech} doc={doc} from={menu.id} text={text} exclude={tileKeys} />}
      </div>
    </div>
  );
}

/** "What comes next": the menu a "+" opens beside its node, with the likely shape first. */
export function NextMenu() {
  const serial = useNextMenu((s) => s.menu?.serial);
  const menu = serial === undefined ? undefined : useNextMenu.getState().menu;
  return menu ? <MenuBody key={menu.serial} menu={menu} /> : null;
}
