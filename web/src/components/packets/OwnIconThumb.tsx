import { useMemo } from 'react';
import { readOwnIcon, type OwnIconReading } from 'oak-format/engine/model/icons/own-svg.js';
import { IconThumb } from '../shell/IconThumb';

export const useOwnIcon = (svg: string): OwnIconReading => useMemo(() => readOwnIcon(svg), [svg]);

/** The drawing of an own icon after it is cleaned; a mark when it cannot be drawn. The name is always written next to it. */
export function OwnIconThumb({ svg, className = 'size-7' }: { svg: string; className?: string }) {
  const reading = useOwnIcon(svg);
  if (reading.ok) return <IconThumb decorative title="" body={reading.icon} className={`${className} text-[#1e1a16]`} />;
  return (
    <span aria-hidden className={`${className} grid flex-none place-items-center rounded-sm bg-risk-soft text-xs font-bold text-risk`}>
      !
    </span>
  );
}
