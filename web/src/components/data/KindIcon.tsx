import { Glyph, type GlyphName } from '../ui/Glyph';
import type { DataKind } from './kinds';

/** The icon and the colours of each kind of datum, the same everywhere. */
export const KIND_LOOK: Readonly<Record<DataKind, { glyph: GlyphName; tone: string }>> = {
  value: { glyph: 'value', tone: 'bg-ok-soft text-ok-ink' },
  packet: { glyph: 'packet', tone: 'bg-packet-soft text-packet' },
  body: { glyph: 'body', tone: 'bg-ink/10 text-ink' },
  table: { glyph: 'table', tone: 'bg-table-soft text-table' },
  endpoint: { glyph: 'endpoint', tone: 'bg-endpoint-soft text-endpoint' },
};

const SIZES = {
  row: { ground: 'size-9 rounded-[12px_12px_12px_4px]', glyph: 'size-[19px]' },
  chip: { ground: 'size-6 rounded-[8px_8px_8px_3px]', glyph: 'size-3.5' },
} as const;

/** What kind of datum it is, with the colour of its kind. The text beside it says the name. */
export function KindIcon({ kind, size = 'row' }: { kind: DataKind; size?: keyof typeof SIZES }) {
  const { glyph, tone } = KIND_LOOK[kind];
  return (
    <span data-kind={kind} className={`grid flex-none place-items-center ${SIZES[size].ground} ${tone}`}>
      <Glyph name={glyph} className={SIZES[size].glyph} />
    </span>
  );
}
