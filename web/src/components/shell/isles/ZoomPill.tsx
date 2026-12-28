import { useSeenZoom } from '../../canvas/seen-zoom';
import { ActionButton, controlClass, Isle } from '../../ui/Isle';
import { useActions } from '../actions/catalog';
import type { Action } from '../actions/types';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { PILL_ON_PHONE, pillBottom, usePillLayout } from './places';

/** The zoom now; pressing it goes back to the real size. */
function ZoomNumber({ action }: { action: Action }) {
  const zoom = useSeenZoom();
  return (
    <button type="button" data-action={action.id} aria-label={canvasTexts().zoom.actualSize} data-tip={action.name} data-tip-keys={action.keys} onClick={action.run} className={controlClass('isle', false, 'min-w-14 tabular-nums')}>
      {Math.round(zoom * 100)}%
    </button>
  );
}

/** Bottom right: find and zoom. Phones keep the number and «fit»; the rest is in the Oak menu. */
export function ZoomPill() {
  const actions = useActions();
  const layout = usePillLayout();
  const t = canvasTexts().zoom;
  const number = <ZoomNumber action={actions.zoom100} />;
  const fit = <ActionButton action={actions.fit} aria-label={t.fitTitle} />;
  return (
    <div
      style={{ bottom: pillBottom(layout) }}
      className={`pointer-events-none absolute right-[var(--room-right)] z-30 flex transition-[bottom,right] duration-500 ease-grow ${layout.mobile ? PILL_ON_PHONE : ''}`}
    >
      <Isle label={islesTexts().zones.view} className="animate-grow">
        {layout.mobile ? (
          <>
            {number}
            {fit}
          </>
        ) : (
          <>
            <ActionButton action={actions.find} />
            <ActionButton action={actions.zoomout} aria-label={t.out} />
            {number}
            <ActionButton action={actions.zoomin} aria-label={t.in} />
            {fit}
          </>
        )}
      </Isle>
    </div>
  );
}
