import type { CSSProperties } from 'react';
import { EDGE } from '../../../store/ui';
import { PanelFrame, type PanelFrameProps } from './PanelHeader';
import { useFloating, type PanelPresence } from './presence';
import { ResizeEdge, type Resizing, type PanelSide } from './ResizeEdge';

/** The corner or the edge that the card grows from. */
export type CardOrigin = PanelSide | 'top-left' | 'top-right';

const ORIGINS: Record<CardOrigin, string> = { left: 'origin-left', right: 'origin-right', 'top-left': 'origin-top-left', 'top-right': 'origin-top-right' };
const AWAY: Keyframe = { opacity: 0, transform: 'scale(.86)' };

/** docked: beside the drawing · drawer: over it, which can still be used · modal: over everything, until it is closed. */
export type CardLevel = 'docked' | 'drawer' | 'modal';

const OVER = 'shadow-[0_2px_4px_rgb(30_26_22/.12),0_18px_52px_rgb(30_26_22/.3)] dark:shadow-[0_18px_52px_rgb(0_0_0/.7)]';

export interface CardPlace {
  /** From the side of the window that the card belongs to. */
  offset: number;
  top: number;
  bottom: number;
  width: number;
}

interface PanelCardProps extends PanelFrameProps, PanelPresence, CardPlace {
  side: PanelSide;
  origin?: CardOrigin;
  level?: CardLevel;
  /** Out of sight, as it was left, while a person touches the drawing under it. */
  away?: boolean;
  resizing?: Resizing;
}

/** A panel that floats beside the drawing, or over it when there is no room. */
export function PanelCard({ title, closeLabel, children, side, origin = side, level = 'docked', offset, top, bottom, width, away = false, resizing, ...presence }: PanelCardProps) {
  const isModal = level === 'modal';
  const { box, onKeyDown, ownPresses } = useFloating({ ...presence, covers: isModal, away: AWAY });
  const place: CSSProperties = { [side]: offset, top, bottom, width, maxWidth: `calc(100% - ${offset + EDGE}px)` };
  return (
    <>
      {isModal && !presence.isLeaving && <div aria-hidden className="absolute inset-0 z-45 animate-fade bg-[#1e1a16]/12 dark:bg-black/40" onClick={presence.onClose} />}
      <div
        ref={box}
        role={level === 'docked' ? undefined : 'dialog'}
        aria-label={level === 'docked' ? undefined : title}
        data-panel={presence.opener}
        tabIndex={-1}
        inert={presence.isLeaving}
        hidden={away}
        style={place}
        onKeyDown={onKeyDown}
        {...ownPresses}
        className={`absolute animate-grow rounded-[18px] outline-none transition-[left,right] duration-500 ease-grow ${isModal ? 'z-45' : 'z-30'} ${ORIGINS[origin]} ${level === 'docked' ? 'shadow-isle' : OVER}`}
      >
        <div className="flex h-full flex-col overflow-clip rounded-[18px] border border-transparent bg-white dark:border-line">
          <PanelFrame title={title} closeLabel={closeLabel} onClose={presence.onClose}>
            {children}
          </PanelFrame>
        </div>
        {resizing && <ResizeEdge side={side} {...resizing} />}
      </div>
    </>
  );
}
