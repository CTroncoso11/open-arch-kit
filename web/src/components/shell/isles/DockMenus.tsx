import { useEffect, useRef } from 'react';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { usePopup } from '../../../store/popup';
import { ActionMenu, type Origin } from '../../ui/ActionMenu';
import { Glyph } from '../../ui/Glyph';
import { Badge, controlClass } from '../../ui/Isle';
import { activeCanvas } from '../../canvas/registry';
import { pick, useActions } from '../actions/catalog';
import type { Action, ActionId } from '../actions/types';
import { CHOSEN, isDrawTool } from './ToolButtons';

interface DockMenuProps {
  id: 'add' | 'panels';
  ids: readonly ActionId[];
  origin: Origin;
}

/** A button of the dock that opens more actions above it. With a drawing tool among them chosen, the button shows it. */
export function DockMenu({ id, ids, origin }: DockMenuProps) {
  const entries = pick(useActions(), ids);
  const { open, close, toggle, root } = usePopup(id);
  const byPointer = useRef(false);
  const chosen = entries.find((entry) => entry.on && isDrawTool(entry.id));
  const pending = entries.find((entry) => entry.badge);
  const label = islesTexts().popups[id];
  // The dock changes what it holds (something plays, something is selected): the menu does not come back with the button.
  useEffect(() => close, [close]);

  const leavingKeys = (entry: Action): Action =>
    isDrawTool(entry.id)
      ? {
          ...entry,
          run: () => {
            entry.run();
            if (byPointer.current) activeCanvas()?.focus?.();
          },
        }
      : entry;

  return (
    <div ref={root} className="relative flex" onClickCapture={(e) => (byPointer.current = e.detail > 0)}>
      <button
        type="button"
        data-opens={id}
        aria-label={chosen ? `${label}: ${chosen.name}` : label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={label}
        data-chosen={chosen ? true : undefined}
        onClick={toggle}
        className={controlClass('dock', false, chosen ? CHOSEN : open ? 'bg-on-bar/15' : '')}
      >
        <Glyph name={chosen?.glyph ?? id} />
        <Badge count={pending?.badge} tone={pending?.tone} />
      </button>
      {open && <ActionMenu label={label} origin={origin} entries={entries.map(leavingKeys)} onClose={close} />}
    </div>
  );
}
