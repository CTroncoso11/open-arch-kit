import { lazy, useRef } from 'react';
import { useDocName } from '../../../hooks/usePageTitle';
import { usePopups } from '../../../store/popup';
import { useLayout, useUi } from '../../../store/ui';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { Glyph } from '../../ui/Glyph';
import { controlClass, Isle } from '../../ui/Isle';
import { LoadWhen } from '../../ui/LoadWhen';
import { useActions } from '../actions/catalog';
import { OakMenu } from './OakMenu';
import { SaveState } from './SaveState';
import { useQuickSites } from './useQuickSites';

const ExportMenu = lazy(() => import('../ExportMenu').then((m) => ({ default: m.ExportMenu })));

/** Where an island of the top sits. It goes over the other floating things while it has something open. */
export const CORNER = 'pointer-events-none absolute top-3 z-30 transition-[left,right] duration-500 ease-grow has-[[role=dialog]]:z-40 has-[[role=menu]]:z-40';

/** Below this width between the cards the two islands do not fit with all their words. */
export const TIGHT_CANVAS = 640;

/** On a phone the name leaves room for the other island, which is wider with the menu of «Compartir». */
const PHONE_NAME = 'max-w-[max(56px,min(190px,calc(100vw-264px)))]';
const PHONE_NAME_SHORT = 'max-w-[max(48px,min(190px,calc(100vw-312px)))]';

/** The Oak menu, the name of what is open and whether it is saved. */
export function IsleLeft() {
  const { device, mobile, canvasWidth, hasPanel } = useLayout();
  const { files } = useActions();
  const name = useDocName() ?? shellTexts().common.files;
  const isShort = useQuickSites().sites.length > 0;
  const trigger = useRef<HTMLButtonElement>(null);
  const isExporting = usePopups((s) => s.open === 'export');
  // A message is said in its place.
  const isUnder = useUi((s) => s.toast !== undefined) && hasPanel;
  return (
    <div className={`${CORNER} left-[var(--room-left)]`}>
      <div className="relative">
        <Isle label={islesTexts().zones.file} className={`rounded-bl-[6px] ${isUnder ? 'opacity-0' : ''}`}>
          <OakMenu trigger={trigger} />
          <button
            type="button"
            data-action={files.id}
            aria-haspopup="dialog"
            aria-expanded={files.on}
            data-tip={files.name}
            data-tip-keys={files.keys}
            onClick={() => {
              usePopups.getState().show(undefined);
              files.run();
            }}
            className={controlClass('isle', files.on, 'min-w-0 gap-1')}
          >
            <span className={`truncate ${mobile ? (isShort ? PHONE_NAME_SHORT : PHONE_NAME) : 'max-w-[190px]'}`}>{name}</span>
            <Glyph name="chevron" className="size-4" />
          </button>
          <SaveState compact={device !== 'desktop' || canvasWidth < TIGHT_CANVAS} />
        </Isle>
        <LoadWhen when={isExporting}>
          <ExportMenu returnFocus={trigger} />
        </LoadWhen>
      </div>
    </div>
  );
}
