import { useEffect, useRef } from 'react';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { usePieces } from '../canvas/player/usePieces';
import { Chip } from '../ui/Chip';
import { Glyph } from '../ui/Glyph';
import { scrollSideways } from '../ui/scroll-sideways';
import { DATA_KINDS, type DataKind, type DataRow } from './kinds';
import { KIND_LOOK } from './KindIcon';

const CHIP = 'flex-none';

/** The box that the list is about: press it to see all the data again. */
function BoxChip({ box, onClear }: { box: string; onClear: () => void }) {
  const name = usePieces().names.piece(box);
  const label = dataPanelTexts().seeAll(name);
  return (
    <Chip aria-label={label} title={label} onClick={onClear} className={CHIP}>
      <span className="max-w-40 truncate">{name}</span>
      <Glyph name="close" className="size-3.5" />
    </Chip>
  );
}

interface KindChipsProps {
  /** What the chips count: the data of the box, or all of them. */
  rows: readonly DataRow[];
  kind: DataKind | undefined;
  onKind: (kind: DataKind | undefined) => void;
  box: string | undefined;
  onClearBox: () => void;
}

/** Which kind of data is in the list, in one row that goes sideways. */
export function KindChips({ rows, kind, onKind, box, onClearBox }: KindChipsProps) {
  const texts = dataPanelTexts();
  const strip = useRef<HTMLDivElement>(null);
  const all = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [kind]);
  useEffect(() => {
    if (box !== undefined && strip.current) strip.current.scrollLeft = 0;
  }, [box]);
  const counts = new Map<DataKind, number>();
  for (const { key } of rows) counts.set(key.kind, (counts.get(key.kind) ?? 0) + 1);
  return (
    <div
      ref={strip}
      data-kind-chips
      role="group"
      aria-label={texts.kindsLabel}
      onWheel={scrollSideways}
      className="flex scroll-px-9 gap-1.5 overflow-x-auto overscroll-x-contain px-2.5 pt-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [@media(max-height:700px)]:-mt-1.5 [@media(max-height:700px)]:pb-1"
    >
      {box !== undefined && (
        <BoxChip
          box={box}
          onClear={() => {
            onClearBox();
            all.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <Chip ref={all} on={kind === undefined} aria-pressed={kind === undefined} held={rows.length} onClick={() => onKind(undefined)} className={CHIP}>
        {texts.all}
      </Chip>
      {DATA_KINDS.map((one) => (
        <Chip key={one} glyph={KIND_LOOK[one].glyph} on={kind === one} aria-pressed={kind === one} held={counts.get(one) ?? 0} onClick={() => onKind(one)} className={CHIP}>
          {texts.kinds[one].many}
        </Chip>
      ))}
    </div>
  );
}
