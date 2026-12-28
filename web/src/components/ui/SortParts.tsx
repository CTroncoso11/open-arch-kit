import { Glyph } from './Glyph';
import { IconButton } from './IconButton';
import type { DropMark, SortRows } from './useSortRows';

interface SortHandleProps {
  sort: Pick<SortRows<HTMLElement>, 'handle'>;
  index: number;
  title: string;
}

export function SortHandle({ sort, index, title }: SortHandleProps) {
  return (
    <span
      aria-hidden
      data-handle={index}
      title={title}
      {...sort.handle(index)}
      className="flex min-h-7 flex-none cursor-grab touch-none items-center px-1 text-muted select-none active:cursor-grabbing pointer-coarse:min-h-11 pointer-coarse:px-2"
    >
      <Glyph name="grip" className="size-4.5" />
    </span>
  );
}

/** Where the dragged row would land. The row it goes in needs `relative`. */
export function DropLine({ mark }: { mark: DropMark | undefined }) {
  return mark && <span aria-hidden data-drop={mark} className={`absolute inset-x-0 h-0.5 rounded bg-brand ${mark === 'before' ? '-top-1' : '-bottom-1'}`} />;
}

interface MoveButtonsProps {
  sort: Pick<SortRows<HTMLElement>, 'step'>;
  index: number;
  count: number;
  up: string;
  down: string;
}

export function MoveButtons({ sort, index, count, up, down }: MoveButtonsProps) {
  return (
    <>
      <IconButton variant="ghost" data-move="up" label={up} disabled={index === 0} onClick={() => sort.step(index, index - 1)}>
        <Glyph name="up" className="size-4" />
      </IconButton>
      <IconButton variant="ghost" data-move="down" label={down} disabled={index === count - 1} onClick={() => sort.step(index, index + 1)}>
        <Glyph name="down" className="size-4" />
      </IconButton>
    </>
  );
}
