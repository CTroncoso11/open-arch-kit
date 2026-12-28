import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { useSidePanel } from '../shell/side-panels';

/** What says that a press on a box puts there the datum that is open. The properties are about the box that is pressed: there a press puts nothing. */
export function usePressNote(locked: boolean): string | undefined {
  const takesPresses = useSidePanel() !== undefined;
  return takesPresses && !locked ? casesPanelTexts().cases.pressBox : undefined;
}
