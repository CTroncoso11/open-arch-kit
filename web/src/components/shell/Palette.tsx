import { lazy, memo, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DiagramTypeSchema, type TechEntry, type Vocab } from '../../api/schemas';
import {
  FAMILY_DEFAULTS,
  FAMILY_LABEL,
  FAMILY_ORDER,
  ICON_LIB_LABEL,
  PRIMARY_FAMILY,
  catalogEntry,
  catalogOffered,
  catalogSections,
  findIconRow,
  iconName,
  matchesSearch,
  parseIconName,
  searchCatalog,
  type CatalogEntry,
  type EdgePreset,
  type IconHit,
  type IconLibId,
  type IconLibMeta,
  type IconManifest,
  type PaletteItem,
  type PaletteKind,
  type PartDiagramType,
  type ShapeFamily,
  type VisualKind,
} from '../../../../src/model/index.ts';
import { isPartKind, PARTS } from '../../spec/parts';
import { currentDefinitions, useCodec, useDoc, useEditable, useParsedDoc, type DocAccess } from '../../store/doc';
import { useIcons } from '../../store/icons';
import { countOf, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { CatalogThumb } from './CatalogThumb';
import { EdgeThumb } from './EdgeThumb';
import { IconGrid, IconGridSkeleton, type IconGridItem } from './IconGrid';
import { MoreShapesDialog } from './MoreShapesDialog';
import { TechIcon, iconItem, startPaletteDrag } from './palette-items';
import { ShapeThumb } from './ShapeThumb';
import { useCurrentFile, useEditableKind, useViewKind, useWorkspace } from '../../store/workspace';
import { addAtCenter } from '../canvas/actions';
import { activeCanvas } from '../canvas/registry';
import { edgeRef, runUi } from '../../commands/run';
import { Button } from '../ui/Button';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { usePopover } from '../ui/usePopover';
import { FORMAT_NAME } from './kinds';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { elementItem, ownElements, setElements, type OfferedElement } from '../elements/element-actions';
import { ElementPicture } from '../elements/ElementPicture';
import { useWrittenDefinitions } from '../styles/look';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const CheatSheet = lazy(() => import('./CheatSheet').then((m) => ({ default: m.CheatSheet })));

const WITH_TECH: ReadonlySet<VisualKind> = new Set(['architecture', 'flow']);
const COLS = 3;
const BASIC_ID = 'shapes:basic';
const ELEMENTS_ID = 'elements';
const TEXTS = shellTexts().palette;

interface TileDef {
  key: string;
  item: PaletteItem;
  label: string;
  visual: ReactNode;
  /** What it is called out loud, when others have the same name on screen. */
  name?: string;
  /** A picture that needs more room than a drawing of a shape. */
  tall?: boolean;
}

function catalogTile(entry: CatalogEntry): TileDef {
  return { key: `shape:${entry.id}`, item: entry.item, label: entry.label, visual: <CatalogThumb entry={entry} /> };
}

function RovingGrid({
  tiles,
  cols = COLS,
  className = 'grid grid-cols-3 gap-[5px]',
  tileClassName = '',
}: {
  tiles: readonly TileDef[];
  cols?: number;
  className?: string;
  tileClassName?: string;
}) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const last = tiles.length - 1;
  const current = Math.min(active, last);

  const focusAt = (next: number): void => {
    const index = Math.max(0, Math.min(last, next));
    setActive(index);
    refs.current[index]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next: number | undefined;
    switch (e.key) {
      case 'ArrowLeft':
        next = index - 1;
        break;
      case 'ArrowRight':
        next = index + 1;
        break;
      case 'ArrowUp':
        next = index - cols;
        break;
      case 'ArrowDown':
        next = index + cols;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    e.preventDefault();
    focusAt(next);
  };

  return (
    <div data-palette-grid className={className}>
      {tiles.map((tile, index) => (
        <button
          key={tile.key}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="button"
          draggable
          tabIndex={index === current ? 0 : -1}
          title={tile.label}
          aria-label={tile.name ?? tile.label}
          onFocus={() => setActive(index)}
          onKeyDown={(e) => onKeyDown(e, index)}
          onDragStart={(e) => startPaletteDrag(e, tile.item, tile.label)}
          onClick={() => addAtCenter(tile.item)}
          className={`flex min-w-0 cursor-grab flex-col items-center gap-1 rounded border border-line bg-white px-1 pt-1.5 pb-1 text-center select-none hover:border-steel hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand active:cursor-grabbing ${tileClassName}`}
        >
          <span className={`flex w-full items-center justify-center text-navy ${tile.tall ? 'h-12' : 'h-7'}`}>{tile.visual}</span>
          <span className="line-clamp-2 w-full text-[9px] leading-[1.15] font-semibold break-words text-navy">{tile.label}</span>
        </button>
      ))}
    </div>
  );
}

export function EdgeTile({ preset }: { preset: EdgePreset }) {
  const armed = useUi((s) => s.edgePreset);
  const pressed = armed === preset.id;
  const onClick = (): void => {
    const { selection } = useSelection.getState();
    const { edges } = selectionParts(selection);
    if (edges.length > 0 && edges.length === countOf(selection)) {
      runUi('style', { ids: edges.map(edgeRef), preset: preset.id }, { keepSelection: true });
      return;
    }
    useUi.getState().setEdgePreset(pressed ? undefined : preset.id);
  };
  return (
    <button
      type="button"
      draggable={false}
      title={preset.label}
      aria-label={preset.label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded border px-1 pt-1.5 pb-1 text-center select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
        pressed ? 'border-navy bg-soft ring-1 ring-bar' : 'border-line bg-white hover:border-steel hover:bg-soft'
      }`}
    >
      <span className="flex h-5 w-full items-center justify-center text-navy">
        <EdgeThumb preset={preset} />
      </span>
      <span className="line-clamp-2 w-full text-[9px] leading-[1.15] font-semibold break-words text-navy">{preset.label}</span>
    </button>
  );
}

function Connectors({ edges }: { edges: readonly EdgePreset[] }) {
  if (edges.length === 0) return null;
  return (
    <div className="mt-1.5">
      <h4 className="px-1 pb-1 text-[9px] font-bold tracking-[.08em] text-muted uppercase">{TEXTS.connectors}</h4>
      <div className="grid grid-cols-3 gap-[5px]">
        {edges.map((preset) => (
          <EdgeTile key={preset.id} preset={preset} />
        ))}
      </div>
    </div>
  );
}

function Section({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelId = useId();
  return (
    <section aria-label={title} className="group">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center px-1 pt-2.5 pb-1.5 text-left text-[10px] font-bold tracking-[.1em] text-muted uppercase select-none focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className="w-3 text-steel">
          <Glyph name="chevron" className={`size-3 transition-transform motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
        </span>
        {title}
      </button>
      {open && (
        <div id={panelId} className="pb-1" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 280px' }}>
          {children}
        </div>
      )}
    </section>
  );
}

function usePartKind(): PartDiagramType | undefined {
  const kind = useViewKind();
  const editable = useEditable();
  return editable && isPartKind(kind) ? kind : undefined;
}

function partTiles(kind: PartDiagramType, query: string): TileDef[] {
  return PARTS[kind].palette
    .filter((e) => matchesSearch(`${e.label} ${e.group ?? ''}`, query))
    .map((e) => ({
      key: `part:${e.key}`,
      item: { type: 'part', key: e.key },
      label: e.label,
      visual: <ShapeThumb kind={e.thumb} />,
    }));
}

function groupTech(tech: readonly TechEntry[], query: string): Map<string, TechEntry[]> {
  const groups = new Map<string, TechEntry[]>();
  for (const t of tech) {
    if (!matchesSearch(`${t.key} ${t.title} ${t.category}`, query)) continue;
    const list = groups.get(t.category);
    if (list) list.push(t);
    else groups.set(t.category, [t]);
  }
  return groups;
}

function techTiles(tech: readonly TechEntry[], brand: boolean): TileDef[] {
  return tech.map((t) => ({
    key: `tech:${t.key}`,
    item: { type: 'tech', key: t.key, title: t.title },
    label: t.title,
    visual: <TechIcon tech={t} brand={brand} />,
  }));
}

/** The elements of the file and the ready set, each with its picture. */
function elementTiles(kind: VisualKind, definitions: Definitions, query: string): TileDef[] {
  const tile = (used: Definitions) => (element: OfferedElement): TileDef => ({
    key: `element:${element.ref}`,
    item: elementItem(element),
    label: element.title,
    name: elementsTexts().element(element.title),
    visual: <ElementPicture template={element.template} definitions={used} kind={kind} title={element.title} packed={element.packed} className="h-12 w-full" />,
    tall: true,
  });
  const matches = ({ ref, title }: OfferedElement): boolean => matchesSearch(`${title} ${ref} ${elementsTexts().palette}`, query);
  return [...ownElements(definitions).filter(matches).map(tile(definitions)), ...setElements().filter(matches).map(tile(NO_DEFINITIONS))];
}

const ElementGrid = memo(function ElementGrid({ kind, definitions, query }: { kind: VisualKind; definitions: Definitions; query: string }) {
  return <RovingGrid tiles={elementTiles(kind, definitions, query)} cols={2} className="grid grid-cols-2 gap-[5px]" />;
});

/** The elements to put in the diagram. Writing in it does not draw them again: only a change of what it defines. */
function Elements({ kind, query }: { kind: VisualKind; query: string }) {
  const now = useWrittenDefinitions();
  const text = JSON.stringify(now);
  const definitions = useMemo(() => now, [text]);
  const stored = useUi((s) => s.paletteOpen[ELEMENTS_ID]) ?? kind === 'architecture';
  const count = [...ownElements(definitions), ...setElements()].length;
  if (query !== '' && elementTiles(kind, definitions, query).length === 0) return null;
  const open = query !== '' || stored;
  return (
    <Section title={query === '' ? `${elementsTexts().palette} (${count})` : elementsTexts().palette} open={open} onToggle={() => query === '' && useUi.getState().setPaletteOpen(ELEMENTS_ID, !stored)}>
      <ElementGrid kind={kind} definitions={definitions} query={query} />
    </Section>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="px-1 py-1.5 text-xs leading-normal text-muted">{children}</p>;

const LOCKED_HINT: Record<Exclude<DocAccess, 'edit'>, string> = {
  view: TEXTS.viewOnly,
  comment: TEXTS.commentOnly,
};

/** «Gráfico» beside the diagram: its settings are in the inspector. */
function InsertChart() {
  const t = shellTexts().chartPanel;
  const insert = (): void => {
    if (runUi('chart_shape', { action: 'insert' }).changed) activeCanvas()?.fitAfterRender?.();
  };
  return (
    <div className="px-1 pt-3">
      <Button type="button" onClick={insert} title={t.insertHint} className="flex w-full items-center justify-center gap-1.5">
        <ShapeThumb kind="chart-series" />
        {t.insert}
      </Button>
    </div>
  );
}

function ReadOnlyHint() {
  const file = useCurrentFile();
  const kind = useViewKind();
  const codec = useCodec();
  const access = useDoc((s) => s.access);
  if (!file) return <Hint>{TEXTS.openDiagram}</Hint>;
  if (access !== 'edit') return <Hint>{LOCKED_HINT[access]}</Hint>;
  if (!codec.editable) {
    return (
      <Hint>
        {TEXTS.importedBefore(FORMAT_NAME[codec.format])}
        <b>{shellTexts().common.convertToOak}</b>
        {TEXTS.importedAfter}
      </Hint>
    );
  }
  const type = DiagramTypeSchema.safeParse(kind);
  return (
    <>
      <Hint>
        {TEXTS.previewBefore}
        <b>{shellTexts().panels.code}</b>
        {TEXTS.previewAfter}
      </Hint>
      <Suspense fallback={null}>
        <CheatSheet current={type.success ? type.data : undefined} />
      </Suspense>
    </>
  );
}

const libLabelOf = (manifest: IconManifest | undefined, lib: IconLibId): string =>
  manifest?.libs.find((meta) => meta.id === lib)?.label ?? ICON_LIB_LABEL[lib];

function hitGridItem(hit: IconHit, manifest: IconManifest | undefined): IconGridItem {
  const libLabel = libLabelOf(manifest, hit.lib);
  return {
    name: hit.name,
    title: hit.title,
    tooltip: `${hit.title} · ${libLabel} / ${hit.category}`,
    libLabel,
  };
}

function IconRecents({ items }: { items: readonly IconGridItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={TEXTS.recentIcons}>
      <h3 className="px-1 pt-3 pb-1.5 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{TEXTS.recentIcons}</h3>
      <IconGrid items={items} />
    </section>
  );
}

function IconLibrarySection({ meta, open, onToggle }: { meta: IconLibMeta; open: boolean; onToggle: () => void }) {
  const status = useIcons((s) => s.status[meta.id]);
  const prepared = useIcons((s) => s.prepared[meta.id]);
  const [category, setCategory] = useState('');
  useEffect(() => {
    if (open && (status === undefined || status === 'idle')) void useIcons.getState().loadIndex(meta.id);
  }, [open, status, meta.id]);
  const items = useMemo<IconGridItem[]>(() => {
    if (!prepared) return [];
    return prepared.rows.flatMap((row) => {
      const cat = meta.categories[row[2]] ?? '';
      if (category && cat !== category) return [];
      const title = row[1];
      return [
        {
          name: iconName({ lib: meta.id, key: row[0] }),
          title,
          tooltip: `${title} · ${meta.label} / ${cat}`,
          libLabel: meta.label,
        },
      ];
    });
  }, [prepared, meta, category]);
  return (
    <Section title={`${meta.label} · ${meta.count}`} open={open} onToggle={onToggle}>
      {status === undefined || status === 'idle' || status === 'loading' ? (
        <>
          <IconGridSkeleton />
          <Hint>{TEXTS.loadingIconsOf(meta.label)}</Hint>
        </>
      ) : status === 'error' ? (
        <>
          <Hint>{TEXTS.iconsFailed}</Hint>
          <div className="px-1 pb-1">
            <Button type="button" onClick={() => void useIcons.getState().loadIndex(meta.id)}>
              {shellTexts().common.retry}
            </Button>
          </div>
        </>
      ) : prepared ? (
        <>
          <div className="px-1 pb-1.5">
            <select
              aria-label={TEXTS.categoryOf(meta.label)}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={`${INPUT} list-field py-1 text-xs`}
            >
              <option value="">{TEXTS.allCategories}</option>
              {meta.categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {items.length > 0 ? <IconGrid items={items} /> : <Hint>{TEXTS.emptyCategory}</Hint>}
        </>
      ) : null}
    </Section>
  );
}

interface ListProps {
  kind: PaletteKind;
  graph: VisualKind | undefined;
  part: PartDiagramType | undefined;
  query: string;
  vocab: Vocab | undefined;
  paletteOpen: Record<string, boolean>;
  paletteFamilies: Partial<Record<string, ShapeFamily[]>>;
  recentShapes: readonly string[];
  brand: boolean;
  onMore: () => void;
}

const PaletteList = memo(function PaletteList({
  kind,
  graph,
  part,
  query,
  vocab,
  paletteOpen,
  paletteFamilies,
  recentShapes,
  brand,
  onMore,
}: ListProps) {
  const queryText = query.trim();
  const enabled = new Set(paletteFamilies[kind] ?? FAMILY_DEFAULTS[kind]);
  const offered = catalogOffered(kind);
  const offeredIds = new Set(offered.map((e) => e.id));
  const recentEntries = recentShapes
    .map((id) => catalogEntry(id))
    .filter((e): e is CatalogEntry => e !== undefined && offeredIds.has(e.id))
    .slice(0, 8);
  const tech = graph !== undefined && WITH_TECH.has(graph);
  const loadingTech = tech && !vocab;
  const partMatches = part ? partTiles(part, queryText) : [];

  const hasElements = graph !== undefined && graph !== 'er';

  const manifest = useIcons((s) => s.manifest);
  const manifestStatus = useIcons((s) => s.manifestStatus);
  const iconStatus = useIcons((s) => s.status);
  const prepared = useIcons((s) => s.prepared);
  const recentIcons = useUi((s) => s.recentIcons);
  const paletteIconLibs = useUi((s) => s.paletteIconLibs);
  const searchIcons = queryText.length >= 2;

  useEffect(() => {
    if (searchIcons) void useIcons.getState().loadAllIndexes();
  }, [searchIcons]);

  const wantsLibraries = paletteIconLibs.length > 0;
  useEffect(() => {
    if (wantsLibraries) void useIcons.getState().loadManifest();
  }, [wantsLibraries]);

  const recentKey = recentIcons
    .map((name) => parseIconName(name)?.lib)
    .filter((lib, index, all): lib is IconLibId => lib !== undefined && all.indexOf(lib) === index)
    .join(',');
  useEffect(() => {
    if (!recentKey) return;
    const libs = recentKey.split(',') as IconLibId[];
    void Promise.all(libs.map((lib) => useIcons.getState().loadIndex(lib)));
  }, [recentKey]);

  const recentItems: IconGridItem[] = recentIcons.flatMap((name) => {
    const ref = parseIconName(name);
    if (!ref) return [];
    const meta = manifest?.libs.find((item) => item.id === ref.lib);
    if (meta?.status === 'blocked') return [];
    const index = prepared[ref.lib];
    const row = index ? findIconRow(index, ref.key) : undefined;
    const title = row?.[1] ?? ref.key;
    const category = row && meta ? (meta.categories[row[2]] ?? '') : '';
    const libLabel = meta?.label ?? ICON_LIB_LABEL[ref.lib];
    return [
      {
        name,
        title,
        tooltip: category ? `${title} · ${libLabel} / ${category}` : `${title} · ${libLabel}`,
        libLabel,
      },
    ];
  });

  const hitItems = searchIcons ? useIcons.getState().catalog().search(queryText, 120).map((hit) => hitGridItem(hit, manifest)) : [];
  const readyLibs = manifest?.libs.filter((meta) => meta.status === 'ready') ?? [];
  const searchLoading =
    searchIcons &&
    hitItems.length === 0 &&
    (manifestStatus === 'idle' ||
      manifestStatus === 'loading' ||
      readyLibs.some((meta) => iconStatus[meta.id] === 'idle' || iconStatus[meta.id] === 'loading'));
  const searchError =
    searchIcons &&
    hitItems.length === 0 &&
    !searchLoading &&
    (manifestStatus === 'error' || readyLibs.some((meta) => iconStatus[meta.id] === 'error'));

  if (queryText) {
    const matches = searchCatalog(kind, queryText);
    const byFamily = new Map<ShapeFamily, CatalogEntry[]>();
    for (const entry of matches) {
      const list = byFamily.get(entry.family);
      if (list) list.push(entry);
      else byFamily.set(entry.family, [entry]);
    }
    const shapeGroups = FAMILY_ORDER.flatMap((family) => {
      const entries = byFamily.get(family);
      if (!entries || entries.length === 0) return [];
      const title = `${FAMILY_LABEL[family]} (${entries.length})${enabled.has(family) ? '' : TEXTS.hidden}`;
      return [{ family, title, entries }];
    });
    const groups = tech && vocab ? [...groupTech(vocab.tech, queryText)] : [];
    const nothing = !(hasElements && elementTiles(graph, currentDefinitions() ?? NO_DEFINITIONS, queryText).length > 0) && shapeGroups.length === 0 && partMatches.length === 0 && groups.length === 0 && !loadingTech && hitItems.length === 0;
    return (
      <>
        {searchIcons && (
          <section aria-label={TEXTS.icons}>
            <h3 className="px-1 pt-3 pb-1.5 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{TEXTS.icons}</h3>
            {searchLoading ? (
              <>
                <IconGridSkeleton />
                <Hint>{TEXTS.loadingIcons}</Hint>
              </>
            ) : searchError ? (
              <>
                <Hint>{TEXTS.iconsFailed}</Hint>
                <div className="px-1 pb-1">
                  <Button type="button" onClick={() => void useIcons.getState().loadAllIndexes()}>
                    {shellTexts().common.retry}
                  </Button>
                </div>
              </>
            ) : hitItems.length > 0 ? (
              <IconGrid items={hitItems} />
            ) : (
              <Hint>{TEXTS.noIconsFor(queryText)}</Hint>
            )}
          </section>
        )}
        {part && partMatches.length > 0 && (
          <Section title={TEXTS.basicShapes} open onToggle={() => undefined}>
            <RovingGrid tiles={partMatches} />
          </Section>
        )}
        {hasElements && <Elements kind={graph} query={queryText} />}
        {shapeGroups.map((group) => (
          <Section key={group.family} title={group.title} open onToggle={() => undefined}>
            <RovingGrid tiles={group.entries.map(catalogTile)} />
          </Section>
        ))}
        {tech && (loadingTech || groups.length > 0) && (
          <section aria-label={TEXTS.technologies}>
            <h3 className="px-1 pt-3 pb-1.5 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{TEXTS.technologies}</h3>
            {loadingTech ? (
              <Hint>{TEXTS.loadingCatalog}</Hint>
            ) : (
              groups.map(([category, list]) => (
                <Section key={category} title={category} open onToggle={() => undefined}>
                  <RovingGrid tiles={techTiles(list, brand)} />
                </Section>
              ))
            )}
          </section>
        )}
        <IconRecents items={recentItems} />
        {nothing && <Hint>{shellTexts().common.noResultsFor(queryText)}</Hint>}
      </>
    );
  }

  const sections = catalogSections(kind, enabled);
  const partAll = part ? partTiles(part, '') : [];
  const techGroups = tech && vocab ? [...groupTech(vocab.tech, '')] : [];
  const librarySections = (manifest?.libs ?? []).filter((meta) => meta.status === 'ready' && paletteIconLibs.includes(meta.id));
  const nothing = sections.length === 0 && partAll.length === 0 && techGroups.length === 0 && !loadingTech;
  return (
    <>
      {recentEntries.length > 0 && (
        <section aria-label={shellTexts().common.recent}>
          <h3 className="px-1 pt-3 pb-1.5 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{shellTexts().common.recent}</h3>
          <RovingGrid
            tiles={recentEntries.map(catalogTile)}
            cols={Math.max(1, recentEntries.length)}
            className="flex gap-[5px] overflow-x-auto pb-1"
            tileClassName="w-[46px] flex-none"
          />
        </section>
      )}
      {part && (
        <Section
          title={TEXTS.basicShapes}
          open={paletteOpen[BASIC_ID] ?? true}
          onToggle={() => useUi.getState().setPaletteOpen(BASIC_ID, !(paletteOpen[BASIC_ID] ?? true))}
        >
          <RovingGrid tiles={partAll} />
        </Section>
      )}
      {hasElements && <Elements kind={graph} query="" />}
      {sections.map((section) => {
        const id = `shapes:${section.family}`;
        const defaultOpen = section.family === 'basic' || section.family === 'general' || PRIMARY_FAMILY[kind] === section.family;
        const open = paletteOpen[id] ?? defaultOpen;
        return (
          <Section key={section.family} title={`${section.label} (${section.count})`} open={open} onToggle={() => useUi.getState().setPaletteOpen(id, !open)}>
            <RovingGrid tiles={section.entries.map(catalogTile)} />
            <Connectors edges={section.edges} />
          </Section>
        );
      })}
      {tech && (loadingTech || techGroups.length > 0) && (
        <section aria-label={TEXTS.technologies}>
          <h3 className="px-1 pt-3 pb-1.5 text-[10px] font-bold tracking-[.1em] text-muted uppercase">{TEXTS.technologies}</h3>
          {loadingTech ? (
            <Hint>{TEXTS.loadingCatalog}</Hint>
          ) : (
            techGroups.map(([category, list]) => {
              const id = `tech:${category}`;
              const stored = paletteOpen[id] ?? false;
              return (
                <Section key={category} title={category} open={stored} onToggle={() => useUi.getState().setPaletteOpen(id, !stored)}>
                  <RovingGrid tiles={techTiles(list, brand)} />
                </Section>
              );
            })
          )}
        </section>
      )}
      <IconRecents items={recentItems} />
      {librarySections.map((meta) => {
        const id = `icon:${meta.id}`;
        const open = paletteOpen[id] ?? false;
        return (
          <IconLibrarySection key={meta.id} meta={meta} open={open} onToggle={() => useUi.getState().setPaletteOpen(id, !open)} />
        );
      })}
      {nothing && <Hint>{TEXTS.noResults}</Hint>}
      <div className="px-1 pt-3 pb-1">
        <Button type="button" onClick={onMore} className="w-full">
          {TEXTS.moreShapes}
        </Button>
      </div>
    </>
  );
});

export function Palette() {
  const vocab = useWorkspace((s) => s.vocab);
  const [query, setQuery] = useState('');
  const { open: menuOpen, setOpen: setMenuOpen, root: menu } = usePopover();
  const [moreOpen, setMoreOpen] = useState(false);
  const graph = useEditableKind();
  const part = usePartKind();
  const kind: PaletteKind | undefined = graph ?? part;
  const paletteOpen = useUi((s) => s.paletteOpen);
  const paletteFamilies = useUi((s) => s.paletteFamilies);
  const recentShapes = useUi((s) => s.recentShapes);
  const brand = useParsedDoc()?.iconColor === 'brand';
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openMore = useCallback(() => {
    setMenuOpen(false);
    setMoreOpen(true);
  }, [setMenuOpen]);

  const firstMatch = (): PaletteItem | undefined => {
    const iconMatch = (): PaletteItem | undefined => {
      const text = query.trim();
      if (text.length < 2) return undefined;
      const hit = useIcons.getState().catalog().search(text, 1)[0];
      return hit ? iconItem(hit.name, hit.title) : undefined;
    };
    if (part) {
      const partHit = partTiles(part, query)[0]?.item;
      if (partHit) return partHit;
      const entry = searchCatalog(part, query)[0];
      if (entry) return entry.item;
      return iconMatch();
    }
    if (!graph) return undefined;
    const entry = searchCatalog(graph, query)[0];
    if (entry) return entry.item;
    if (WITH_TECH.has(graph) && vocab) {
      const tech = vocab.tech.find((t) => matchesSearch(`${t.key} ${t.title} ${t.category}`, query));
      if (tech) return { type: 'tech', key: tech.key, title: tech.title };
    }
    return iconMatch();
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      const first = firstMatch();
      if (!first) return;
      e.preventDefault();
      addAtCenter(first);
    } else if (e.key === 'ArrowDown') {
      const firstTile = bodyRef.current?.querySelector<HTMLButtonElement>('[data-palette-grid] button');
      if (!firstTile) return;
      e.preventDefault();
      firstTile.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (query) {
        setQuery('');
        return;
      }
      if (useUi.getState().edgePreset !== undefined) {
        useUi.getState().setEdgePreset(undefined);
        return;
      }
      searchRef.current?.blur();
      activeCanvas()?.focus?.();
    }
  };

  const body = kind ? (
    <>
      {kind !== 'chart' && <InsertChart />}
      <PaletteList
        kind={kind}
        graph={graph}
        part={part}
        query={query}
        vocab={vocab}
        paletteOpen={paletteOpen}
        paletteFamilies={paletteFamilies}
        recentShapes={recentShapes}
        brand={brand}
        onMore={openMore}
      />
    </>
  ) : (
    <ReadOnlyHint />
  );

  return (
    <section aria-label={TEXTS.label} className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-white pt-2.5 pr-2.5 pb-1.5 pl-3.5">
        <input
          ref={searchRef}
          type="search"
          value={query}
          disabled={!kind}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder={TEXTS.search}
          aria-label={TEXTS.searchLabel}
          autoComplete="off"
          data-palette-search
          className={`${INPUT} py-1 text-xs`}
        />
        {kind && (
          <div ref={menu} className="relative">
            <Button type="button" aria-label={TEXTS.options} aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)} className="px-1.5">
              <Glyph name="more" className="size-4" />
            </Button>
            {menuOpen && (
              <div className="absolute right-0 z-20 mt-1 w-40 rounded border border-line bg-white p-1 shadow-lg">
                <button type="button" onClick={openMore} className="w-full cursor-pointer rounded px-2 py-1.5 text-left text-xs text-navy hover:bg-soft">
                  {TEXTS.moreShapes}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-auto px-2.5 pb-3">
        {body}
      </div>
      {kind && <MoreShapesDialog kind={kind} open={moreOpen} onClose={() => setMoreOpen(false)} />}
    </section>
  );
}
