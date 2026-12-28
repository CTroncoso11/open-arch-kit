import { isleSelectionTexts } from '../../../../src/i18n/isle-selection.ts';
import { islesTexts } from '../../../../src/i18n/isles.ts';
import { useSelection } from '../../store/selection';
import { Glyph } from '../ui/Glyph';
import { controlClass } from '../ui/Isle';
import { keepKeyboard, SelectionButtons } from './SelectionPopups';

/**
 * One row, whatever the phone: the buttons share the width, down to 40 px each; where not even that fits, they keep 44 px
 * and the row scrolls with one of them cut. It has no place of its own, so that it does not cut the popups.
 */
const ROW =
  '-mx-1.5 -my-1 flex items-center justify-center-safe overflow-x-auto px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:min-w-10 [&>*]:shrink [&>*]:basis-11 max-[355px]:[&>*]:min-w-11 [&>button]:px-0 [&>div>button]:w-full [&>div>button]:min-w-0 [&>div>button]:px-0';

/** The actions of the selection as the content of the dock: on phones. */
export function SelectionDock() {
  const isEmpty = useSelection((s) => s.selection.kind === 'none');
  const clear = useSelection((s) => s.clear);
  if (isEmpty) return null;
  const unselect = isleSelectionTexts().unselect;
  return (
    <div role="group" aria-label={islesTexts().zones.selection} className="relative" onMouseDown={keepKeyboard}>
      <SelectionButtons surface="dock" side="up" first={['rename', 'fill']} className={ROW}>
        <button type="button" aria-label={unselect} data-tip={unselect} onClick={clear} className={controlClass('dock')}>
          <Glyph name="close" />
        </button>
      </SelectionButtons>
    </div>
  );
}
