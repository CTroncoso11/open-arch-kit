import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { ActionButton, Isle } from '../../ui/Isle';
import { pick, useActions } from '../actions/catalog';
import { aboveDock, usePillLayout } from './places';
import { PANEL_IDS } from './ToolButtons';

/** The panels of the right side, on a desktop. */
export function Rail() {
  const panels = pick(useActions(), PANEL_IDS);
  const layout = usePillLayout();
  return (
    <div style={{ bottom: aboveDock(layout) }} className="pointer-events-none absolute top-[76px] right-[var(--room-right)] z-30 flex items-center transition-[right,bottom] duration-500 ease-grow">
      <Isle vertical label={islesTexts().zones.panels} className="max-h-full overflow-y-auto">
        {panels.map((action) => (
          <ActionButton key={action.id} action={action} {...(action.counted ? { 'aria-label': action.counted, 'data-tip': action.counted } : {})} />
        ))}
      </Isle>
    </div>
  );
}
