import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { Isle } from '../../ui/Isle';
import { aboveDock, usePillLayout } from './places';
import { DRAW_IDS, Highlight, ToolButton } from './ToolButtons';

/** The drawing tools of a tablet, on the left edge of the free canvas. */
export function SideDock() {
  const layout = usePillLayout();
  return (
    <div style={{ bottom: aboveDock(layout) }} className="pointer-events-none absolute top-[76px] left-[var(--room-left)] z-30 flex items-center transition-[left,bottom] duration-500 ease-grow">
      <Isle surface="dock" vertical label={islesTexts().zones.tools} className="relative max-h-full overflow-y-auto">
        <Highlight />
        {[...DRAW_IDS, 'shapes' as const].map((id) => (
          <ToolButton key={id} id={id} />
        ))}
      </Isle>
    </div>
  );
}
