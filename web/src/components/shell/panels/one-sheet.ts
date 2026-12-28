import { useAssist } from '../../../store/assist';
import { layoutOf, useUi } from '../../../store/ui';
import { usePlayer } from '../../canvas/player/store';
import { closeSide } from '../side-panels';

/* On a phone there is one sheet at a time. `store/ui.ts` sees to its own panels; the assistant has its own store. */

function closeOthers(): void {
  closeSide();
  const { drawer, togglePalette, toggleCode, closeFiles } = useUi.getState();
  closeFiles();
  if (drawer === 'palette') togglePalette();
  if (drawer === 'code') toggleCode();
}

/** Closes the panel that is open on a phone, whatever it is. */
export function closeSheet(): void {
  closeOthers();
  useAssist.getState().setOpen(false);
}

useAssist.subscribe((s, prev) => {
  if (s.open === prev.open) return;
  if (s.open && layoutOf(useUi.getState()).mobile) closeOthers();
  useUi.setState({ assisting: s.open });
});

useUi.subscribe((s, prev) => {
  if (!s.assisting || !layoutOf(s).mobile) return;
  if ((s.showSide && !prev.showSide) || (s.filesOpen && !prev.filesOpen) || (s.drawer && s.drawer !== prev.drawer)) useAssist.getState().setOpen(false);
});

// What plays has to be seen: the sheet goes down with it, and comes back after unless a person moved it.
let lowered = false;
usePlayer.subscribe((s, prev) => {
  if ((s.preset === undefined) === (prev.preset === undefined)) return;
  const { sheet, setSheet, drawer } = useUi.getState();
  if (s.preset === undefined) {
    if (lowered && sheet === 'peek') setSheet('half');
    lowered = false;
  } else if (drawer === 'code') {
    // What plays from the code is seen beside its lines.
    if (sheet === 'tall') setSheet('half');
  } else if (sheet !== 'peek' && layoutOf(useUi.getState()).sheet > 0) {
    lowered = true;
    setSheet('peek');
  }
});
