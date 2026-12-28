import type { RefObject } from 'react';
import favicon from '../../../assets/oak/favicon.svg';
import faviconDark from '../../../assets/oak/favicon-oscuro.svg';
import { SEARCH_KEYS } from '../../../hooks/useShortcuts';
import { usePopup, usePopups } from '../../../store/popup';
import { useLayout } from '../../../store/ui';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { useCloud, useCollab } from '../../cloud/state';
import { ActionMenu, ROW, type MenuEntry } from '../../ui/ActionMenu';
import { Glyph } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { Kbd } from '../../ui/Kbd';
import { pick, useActions } from '../actions/catalog';
import { AccountRows, MenuLine, WhoAmI } from './AccountMenu';

/** The mark of Oak without its name, in the colours of each theme. */
export const OakMark = () => (
  <>
    <img src={favicon} alt="" className="size-7 dark:hidden" />
    <img src={faviconDark} alt="" className="hidden size-7 dark:block" />
  </>
);

/** The logo button and everything about the file, the view and the settings. On phones it also has the zoom and the account. */
export function OakMenu({ trigger }: { trigger: RefObject<HTMLButtonElement | null> }) {
  const { open, close, toggle, root } = usePopup('menu');
  const actions = useActions();
  const { mobile } = useLayout();
  const collab = useCollab();
  const hasAccount = useCloud((s) => s.user !== null && s.user !== undefined) && collab && mobile;
  const texts = islesTexts();
  const entries: MenuEntry[] = [
    ...pick(actions, ['export', 'versions', 'arrange', 'pageview']),
    '|',
    ...pick(actions, ['save', 'autosave', 'newtab']),
    '|',
    ...pick(actions, ['theme', 'motion', 'lang', 'keys']),
    ...(mobile ? ['|' as const, ...pick(actions, ['find', 'zoomin', 'zoomout'])] : []),
  ];
  const search = (
    <button type="button" role="menuitem" className={ROW} onClick={() => usePopups.getState().show('search')}>
      <Glyph name="find" />
      <span className="flex-1">{texts.search.open}</span>
      <Kbd>{SEARCH_KEYS}</Kbd>
    </button>
  );
  return (
    <div ref={root} className="flex flex-none">
      <button
        ref={trigger}
        type="button"
        aria-label={texts.menu}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={texts.menu}
        onClick={toggle}
        className={controlClass('isle', open, 'px-1.5')}
      >
        <OakMark />
      </button>
      {open && (
        <ActionMenu label={texts.menu} origin="top-left" entries={entries} onClose={close} header={search} className="max-h-[min(78dvh,640px)]! w-[264px]">
          {hasAccount && (
            <>
              <MenuLine />
              <WhoAmI />
              <AccountRows onClose={close} />
            </>
          )}
        </ActionMenu>
      )}
    </div>
  );
}
