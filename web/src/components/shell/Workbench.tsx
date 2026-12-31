import { lazy, Suspense, useEffect, type CSSProperties } from 'react';
import { useAgentView } from '../../hooks/useAgentView';
import { usePageTitle } from '../../hooks/usePageTitle';
import { watchFormatRaise } from '../../store/format-raised';
import { usePopups } from '../../store/popup';
import { useLayout, type Layout } from '../../store/ui';
import { CanvasPanel } from '../canvas/CanvasPanel';
import { useOrderBar } from '../canvas/order-bar';
import '../canvas/player/opener';
import { watchReview } from '../review/store';
import { usePlayer } from '../canvas/player/store';
import { LoadWhen } from '../ui/LoadWhen';
import { ActionsProvider } from './actions/catalog';
import { ActionSearch } from './ActionSearch';
import { Dock } from './isles/Dock';
import { IsleLeft } from './isles/IsleLeft';
import { IsleRight } from './isles/IsleRight';
import { Notices } from './isles/Notices';
import { PagesPill } from './isles/PagesPill';
import { Rail } from './isles/Rail';
import { SideDock } from './isles/SideDock';
import { ZoomPill } from './isles/ZoomPill';
import { PanelHost } from './panels/PanelHost';
import { openKeptPanel } from './side-panels';

const PlayerStage = lazy(() => import('../canvas/player/PlayerStage').then((m) => ({ default: m.PlayerStage })));

/** Where the free part of the canvas starts, for the classes of what floats: `left-[var(--room-left)]`. */
const roomOf = ({ roomLeft, roomRight }: Layout): CSSProperties & Record<'--room-left' | '--room-right', string> => ({ '--room-left': `${roomLeft}px`, '--room-right': `${roomRight}px` });

/** The open diagram: the canvas takes the whole window and everything else floats over it. */
export function Workbench() {
  const layout = useLayout();
  const isQuiet = useOrderBar((s) => s.pressing);
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  usePageTitle();
  useAgentView();
  useEffect(openKeptPanel, []);
  useEffect(() => watchFormatRaise(), []);
  useEffect(() => watchReview(), []);
  useEffect(() => () => usePopups.getState().show(undefined), []);

  return (
    <ActionsProvider>
      <div data-workbench data-device={layout.device} data-quiet={isQuiet || undefined} data-playing={isPlaying || undefined} data-sheet={layout.hasPanel || undefined} style={roomOf(layout)} className="relative h-full min-h-0 min-w-0 overflow-hidden bg-canvas">
        <CanvasPanel>
          {isPlaying && (
            <Suspense fallback={null}>
              <PlayerStage />
            </Suspense>
          )}
          <PagesPill />
          <ZoomPill />
          {layout.device === 'desktop' && <Rail />}
          {layout.device === 'tablet' && <SideDock />}
          <Notices />
          <PanelHost />
          <IsleLeft />
          <IsleRight />
          <Dock />
        </CanvasPanel>
        <LoadWhen when={usePopups((s) => s.open === 'search')}>
          <ActionSearch />
        </LoadWhen>
      </div>
    </ActionsProvider>
  );
}
