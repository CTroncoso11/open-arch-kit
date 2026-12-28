import type { DragEvent } from 'react';
import { PALETTE_MIME, type PaletteItem } from '../../../../src/model/index.ts';
import { setDraggedItem } from '../canvas/dragged-item';
import type { TechEntry } from '../../api/schemas';
import { Icon } from '../ui/Icon';
import { ShapeThumb } from './ShapeThumb';

/** The technology's icon as the open diagram draws it: `brand` is its `iconColor`. Cloud icons always have their own colours. */
export function TechIcon({ tech, brand }: { tech: TechEntry | undefined; brand: boolean }) {
  const icon = brand ? (tech?.logo ?? tech?.icon) : tech?.icon;
  const isLogo = icon !== undefined && (icon.startsWith('vi-') || (brand && tech?.color !== undefined));
  return (
    <span className={`flex size-[26px] flex-none items-center justify-center rounded-md ${isLogo ? 'bg-[#fff]' : 'bg-[#fbeadc]'}`}>
      {icon ? <Icon id={icon} color={brand ? tech?.color : undefined} className="size-[18px]" /> : <ShapeThumb kind="box" />}
    </span>
  );
}

export function iconItem(ref: string, title: string, free = false): PaletteItem {
  return free ? { type: 'icon', ref, title, free: true } : { type: 'icon', ref, title };
}

export function startPaletteDrag(e: DragEvent<HTMLButtonElement>, item: PaletteItem, label: string): void {
  const transfer = e.dataTransfer;
  transfer.setData(PALETTE_MIME, JSON.stringify(item));
  setDraggedItem(item);
  transfer.setData('text/plain', label);
  transfer.effectAllowed = 'copy';
  const thumb = e.currentTarget.querySelector('svg');
  if (thumb && typeof transfer.setDragImage === 'function') {
    const rect = thumb.getBoundingClientRect();
    transfer.setDragImage(thumb, rect.width / 2 || 20, rect.height / 2 || 14);
  }
}
