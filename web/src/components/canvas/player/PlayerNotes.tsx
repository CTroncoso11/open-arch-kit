import type { ReactNode } from 'react';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { useLayout } from '../../../store/ui';
import { useDockShape } from './dock-shape';

/** What floats over the dock while something plays, in the middle of the free part of the canvas. */
export function OverDock({ children }: { children: ReactNode }) {
  const { insets } = useLayout();
  const { extra } = useDockShape();
  return (
    <div style={{ bottom: insets.bottom + extra, left: insets.left, right: insets.right }} className="pointer-events-none absolute flex justify-center transition-[bottom,left,right] duration-500 ease-grow *:pointer-events-auto">
      {children}
    </div>
  );
}

/** It waits a moment, so that what is made at once does not blink. */
export const PlayerWait = () => (
  <OverDock>
    <p role="status" className="m-0 animate-fade rounded-[18px] bg-white px-4 py-2.5 text-xs text-muted shadow-isle [animation-delay:.3s] [animation-fill-mode:backwards]">
      {canvasTexts().player.generating}
    </p>
  </OverDock>
);

export const PlayerError = ({ text }: { text: string }) => (
  <OverDock>
    <p role="alert" className="m-0 max-h-[30vh] max-w-[640px] animate-grow overflow-auto rounded-[18px] border border-[#ebbfcb] bg-risk-soft px-4 py-2.5 font-mono text-xs whitespace-pre-wrap text-risk shadow-isle">
      {text}
    </p>
  </OverDock>
);
