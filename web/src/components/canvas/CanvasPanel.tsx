import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { useCanvasKeys } from '../../hooks/useCanvasKeys';
import { usePreview } from '../../store/preview';
import { useLayout } from '../../store/ui';
import { BlankHint, EmptyState } from './CanvasOverlays';
import { ContextMenu } from './ContextMenu';
import { CanvasController } from './controller';
import { FindBox } from './FindBox';
import { useFreeCanvas } from './free-canvas';
import { LabelEditor } from './LabelEditor';
import { NextMenu } from './NextMenu';
import { useAnimationPanel } from './player/store';
import { SelectionBar } from './SelectionBar';
import { ShapeTextEditor } from './ShapeTextEditor';
import { useElementEditor } from '../elements/store';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

const ElementEditor = lazy(() => import('../elements/ElementEditor').then((m) => ({ default: m.ElementEditor })));
/** Only who edits an animation needs them. */
const Timeline = lazy(() => import('./player/Timeline').then((m) => ({ default: m.Timeline })));
const PickBar = lazy(() => import('./player/PickBar').then((m) => ({ default: m.PickBar })));

/** The drawing and what belongs to it; `children` float over it. */
export function CanvasPanel({ children }: { children?: ReactNode }) {
  const animating = useAnimationPanel((s) => s.open);
  const drawing = useElementEditor((s) => s.open !== undefined);
  const { mobile } = useLayout();
  const stageRef = useRef<HTMLDivElement>(null);
  const stale = usePreview((s) => s.error !== undefined);
  const free = useFreeCanvas();
  useCanvasKeys();

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const controller = new CanvasController(stage);
    return () => controller.dispose();
  }, []);

  return (
    <div className="grid h-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]">
      <div className="relative min-h-0 min-w-0">
        <section className={`absolute inset-0 overflow-hidden ${free ? 'bg-[#fdfbf8]' : 'bg-[#f3efea]'}`} aria-label={canvasTexts().panel.label}>
          <div ref={stageRef} className={`absolute inset-0 transition-opacity duration-150 ${stale ? 'opacity-45' : ''}`} />
          <EmptyState />
          <BlankHint />
          <ShapeTextEditor />
          <LabelEditor />
          <SelectionBar />
          <NextMenu />
          <ContextMenu />
          <FindBox />
          {drawing && (
            <Suspense>
              <ElementEditor />
            </Suspense>
          )}
        </section>
        {children}
      </div>
      {animating && (
        <Suspense>
          <PickBar />
          {/* On a phone the sheet of the steps is over it. */}
          {!mobile && <Timeline />}
        </Suspense>
      )}
    </div>
  );
}
