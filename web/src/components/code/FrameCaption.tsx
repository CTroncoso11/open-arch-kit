import { createPortal } from 'react-dom';
import { useLayout } from '../../store/ui';

/** What instant of an animation the canvas shows, under the drawing. */
export function FrameCaption({ text }: { text: string }) {
  const { insets } = useLayout();
  return createPortal(
    <div style={{ left: insets.left, right: insets.right, bottom: insets.bottom + 4 }} className="pointer-events-none fixed z-20 flex justify-center">
      <p role="status" className="m-0 max-w-[92%] animate-fade truncate rounded-[12px_12px_12px_4px] bg-bar px-3.5 py-1.5 text-sm font-bold text-on-bar">
        {text}
      </p>
    </div>,
    document.body,
  );
}
