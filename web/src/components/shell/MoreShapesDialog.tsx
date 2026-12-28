import { useEffect, useId, useRef, useState } from 'react';
import {
  FAMILY_DEFAULTS,
  FAMILY_LABEL,
  FAMILY_ORDER,
  catalogSections,
  iconName,
  matchesSearch,
  type CatalogEntry,
  type IconLibId,
  type IconLibMeta,
  type PaletteKind,
  type ShapeFamily,
} from '../../../../src/model/index.ts';
import { useIcons } from '../../store/icons';
import { useUi } from '../../store/ui';
import { addAtCenter } from '../canvas/actions';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Dialog } from '../ui/Dialog';
import { INPUT } from '../ui/TextInput';
import { CatalogThumb } from './CatalogThumb';
import { IconThumb } from './IconThumb';
import { iconItem } from './palette-items';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const TEXTS = shellTexts().moreShapes;

interface FamilyOffers {
  family: ShapeFamily;
  entries: readonly CatalogEntry[];
}

function offersOf(kind: PaletteKind): FamilyOffers[] {
  return catalogSections(kind).map((section) => ({ family: section.family, entries: section.entries }));
}

const substituteTitle = (name: string): string => {
  const slug = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};

function useRowVisible(ref: { readonly current: HTMLDivElement | null }, active: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setVisible(entry.isIntersecting);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, ref]);
  return active && visible;
}

function LibraryRow({ meta, checked, onToggle }: { meta: IconLibMeta; checked: boolean; onToggle: (on: boolean) => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const visible = useRowVisible(rowRef, true);
  const status = useIcons((s) => s.status[meta.id]);
  const prepared = useIcons((s) => s.prepared[meta.id]);

  useEffect(() => {
    if (!visible || meta.status !== 'ready') return;
    if (status === undefined || status === 'idle') void useIcons.getState().loadIndex(meta.id);
  }, [visible, meta.id, meta.status, status]);

  const previewRows = meta.status === 'ready' ? (prepared?.rows.slice(0, 4) ?? []) : [];
  const previewNames = previewRows.map((row) => iconName({ lib: meta.id, key: row[0] })).join('\n');
  useEffect(() => {
    if (!visible || !previewNames) return;
    void useIcons.getState().loadBodies(previewNames.split('\n'));
  }, [visible, previewNames]);

  const blocked = meta.status === 'blocked';
  return (
    <div ref={rowRef} className="flex flex-col gap-1.5 rounded border border-line px-2.5 py-2">
      <div className="flex items-center gap-2.5">
        <label className={`inline-flex items-center gap-1.5 text-xs font-semibold select-none ${blocked ? 'cursor-default text-muted' : 'cursor-pointer text-ink'}`}>
          <input
            type="checkbox"
            disabled={blocked}
            checked={!blocked && checked}
            onChange={(e) => onToggle(e.target.checked)}
            className="size-3.5 accent-action"
          />
          {meta.label}
        </label>
        <span className="text-[11px] text-muted">{meta.count}</span>
        {meta.status === 'ready' && (
          <div className="ml-auto flex items-center gap-1">
            {previewRows.length > 0
              ? previewRows.map((row) => (
                  <IconThumb key={row[0]} name={iconName({ lib: meta.id, key: row[0] })} title={row[1]} className="size-6" />
                ))
              : Array.from({ length: 4 }, (_, i) => <span key={i} aria-hidden className="size-6 animate-pulse rounded border border-line bg-soft" />)}
          </div>
        )}
      </div>
      {blocked && (
        <>
          {(TEXTS.blocked[meta.id] ?? meta.reason) && <p className="text-[11px] leading-normal text-muted">{TEXTS.blocked[meta.id] ?? meta.reason}</p>}
          {meta.substitutes && meta.substitutes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {meta.substitutes.map((sub) => {
                const title = substituteTitle(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    title={sub}
                    onClick={() => addAtCenter(iconItem(sub, title))}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-line bg-white px-1.5 py-0.5 text-[11px] text-navy hover:border-steel hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
                  >
                    <IconThumb name={sub} title={title} decorative className="size-3.5" />
                    {title}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      <p className="text-[11px] leading-normal text-muted">
        © {meta.licence.holder} · {meta.licence.terms}{' '}
        <a href={meta.licence.url} target="_blank" rel="noreferrer" className="text-blue underline">
          {TEXTS.terms}
        </a>
      </p>
    </div>
  );
}

function IconsTab({
  selected,
  onToggle,
}: {
  selected: ReadonlySet<IconLibId>;
  onToggle: (lib: IconLibId, on: boolean) => void;
}) {
  const manifest = useIcons((s) => s.manifest);
  const status = useIcons((s) => s.manifestStatus);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    void useIcons.getState().loadManifest();
  }, []);

  const libs = manifest?.libs.filter((meta) => matchesSearch(`${meta.label} ${meta.id}`, filter)) ?? [];
  return (
    <>
      <input
        type="search"
        aria-label={TEXTS.filterLibraries}
        placeholder={TEXTS.filterPlaceholder}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className={`${INPUT} py-1 text-xs`}
      />
      {!manifest && (status === 'idle' || status === 'loading') ? (
        <p className="px-1 py-1.5 text-xs text-muted">{TEXTS.loadingLibraries}</p>
      ) : !manifest && status === 'error' ? (
        <div className="flex items-center gap-2 px-1 py-1.5">
          <p className="text-xs text-muted">{TEXTS.librariesFailed}</p>
          <Button type="button" onClick={() => void useIcons.getState().loadManifest()}>
            {shellTexts().common.retry}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {libs.map((meta) => (
            <LibraryRow key={meta.id} meta={meta} checked={selected.has(meta.id)} onToggle={(on) => onToggle(meta.id, on)} />
          ))}
          {manifest && libs.length === 0 && <p className="px-1 py-1.5 text-xs text-muted">{TEXTS.noLibrariesFor(filter.trim())}</p>}
        </div>
      )}
    </>
  );
}

export function MoreShapesDialog({ kind, open, onClose }: { kind: PaletteKind; open: boolean; onClose: () => void }) {
  const titleId = useId();
  const paletteFamilies = useUi((s) => s.paletteFamilies);
  const paletteIconLibs = useUi((s) => s.paletteIconLibs);
  const manifest = useIcons((s) => s.manifest);
  const [tab, setTab] = useState<'formas' | 'iconos'>('formas');
  const [selected, setSelected] = useState<ReadonlySet<ShapeFamily>>(() => new Set(FAMILY_DEFAULTS[kind]));
  const [selectedLibs, setSelectedLibs] = useState<ReadonlySet<IconLibId>>(() => new Set());
  const offers = offersOf(kind);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(paletteFamilies[kind] ?? FAMILY_DEFAULTS[kind]));
  }, [open, kind, paletteFamilies]);

  useEffect(() => {
    if (!open) {
      setTab('formas');
      return;
    }
    setSelectedLibs(new Set(paletteIconLibs));
  }, [open, paletteIconLibs]);

  const toggle = (family: ShapeFamily, on: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(family);
      else next.delete(family);
      return next;
    });
  };

  const toggleLib = (lib: IconLibId, on: boolean): void => {
    setSelectedLibs((prev) => {
      const next = new Set(prev);
      if (on) next.add(lib);
      else next.delete(lib);
      return next;
    });
  };

  const reset = (): void => {
    if (tab === 'formas') setSelected(new Set(FAMILY_DEFAULTS[kind]));
    else setSelectedLibs(new Set());
  };

  const apply = (): void => {
    const families = FAMILY_ORDER.filter((family) => selected.has(family));
    useUi.getState().setPaletteFamilies(kind, families);
    if (manifest) {
      const libs = manifest.libs.filter((meta) => meta.status === 'ready' && selectedLibs.has(meta.id)).map((meta) => meta.id);
      useUi.getState().setPaletteIconLibs(libs);
    }
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} className="w-[560px] max-w-[95vw]">
      <div className="flex flex-col gap-3 p-4">
        <h2 id={titleId} className="text-sm font-bold text-navy">
          {TEXTS.title}
        </h2>
        <div role="tablist" aria-label={TEXTS.sections} className="flex gap-1 border-b border-line">
          {(
            [
              ['formas', TEXTS.shapes],
              ['iconos', TEXTS.icons],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`cursor-pointer border-b-2 px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                tab === value ? 'border-navy text-navy' : 'border-transparent text-muted hover:text-navy'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'formas' ? (
          <div role="tabpanel" aria-label={TEXTS.shapes} className="flex max-h-[60vh] flex-col gap-3 overflow-auto">
            {offers.map(({ family, entries }) => (
              <div key={family} className="flex items-center gap-3 rounded border border-line px-2.5 py-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Checkbox
                    id={`${titleId}-${family}`}
                    label={`${FAMILY_LABEL[family]} (${entries.length})`}
                    checked={selected.has(family)}
                    onChange={(on) => toggle(family, on)}
                    className="font-semibold text-ink"
                  />
                  <div className="flex items-center gap-1 pl-5 text-navy">
                    {entries.slice(0, 3).map((entry) => (
                      <CatalogThumb key={entry.id} entry={entry} className="h-5 w-7" />
                    ))}
                  </div>
                </div>
              </div>
            ))}
            {offers.length === 0 && <p className="px-1 text-xs text-muted">{TEXTS.noFamilies}</p>}
          </div>
        ) : (
          <div role="tabpanel" aria-label={TEXTS.icons} className="flex max-h-[60vh] flex-col gap-2 overflow-auto">
            <IconsTab selected={selectedLibs} onToggle={toggleLib} />
          </div>
        )}
        <div className="flex justify-between gap-2 pt-1">
          <Button type="button" onClick={reset}>
            {shellTexts().common.reset}
          </Button>
          <Button type="button" variant="primary" onClick={apply}>
            {TEXTS.apply}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
