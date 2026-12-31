import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { langSwitch } from '../../../i18n/lang-switch';
import { useAssist } from '../../../store/assist';
import { motionIsFull, useUi, type Theme } from '../../../store/ui';
import { openCloudDialog } from '../../cloud/doc-actions';
import { logout, useCloud, useCollab } from '../../cloud/state';
import type { Action, ActionGroup, ActionId } from './types';

export type HomeActionId = 'connect' | 'tokens' | 'exit' | 'account' | 'theme' | 'motion' | 'lang' | 'keys';
export type HomeActions = Readonly<Record<HomeActionId, Action>>;

const NEXT_THEME: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' };

const GLYPHS: Record<HomeActionId, Action['glyph']> = { connect: 'connect', tokens: 'tokens', exit: 'exit', account: 'remove', theme: 'theme', motion: 'motion', lang: 'lang', keys: 'keys' };

/** The actions that need no open diagram: the account and the settings. Apart from the others, so that the list and the login do not download the editor. */
export function useHomeActions(): HomeActions {
  const theme = useUi((s) => s.theme);
  const isMoving = motionIsFull(useUi((s) => s.motion));
  const collab = useCollab();
  const user = useCloud((s) => s.user);
  const texts = islesTexts();
  const ui = useUi.getState();
  const make = (group: ActionGroup, id: HomeActionId, rest: Omit<Action, 'id' | 'group' | 'name' | 'glyph'>): Action => ({ id, group, name: texts.actions[id], glyph: GLYPHS[id], ...rest });
  return {
    connect: make('people', 'connect', { run: () => useAssist.getState().setConnecting('editor') }),
    tokens: make('people', 'tokens', { hidden: !collab || !user, run: () => openCloudDialog('tokens') }),
    exit: make('people', 'exit', { hidden: !collab || !user, run: () => (user?.kind === 'guest' ? openCloudDialog('logout') : void logout()) }),
    account: make('people', 'account', { hidden: !collab || user?.kind !== 'google', run: () => openCloudDialog('account') }),
    theme: make('settings', 'theme', { value: shellTexts().themes[theme], run: () => ui.setTheme(NEXT_THEME[theme]) }),
    motion: make('settings', 'motion', { on: isMoving, value: isMoving ? texts.values.yes : texts.values.no, run: () => ui.setMotion(isMoving ? 'reduced' : 'full') }),
    lang: make('settings', 'lang', { run: () => langSwitch().change() }),
    keys: make('settings', 'keys', { keys: '?', run: () => ui.setShortcutsOpen(true) }),
  };
}

/** The parts of the bars and of the menus, in the order of the approved design. */
export const pick = <Id extends ActionId>(actions: Readonly<Record<Id, Action>>, ids: readonly Id[]): Action[] => ids.map((id) => actions[id]);
