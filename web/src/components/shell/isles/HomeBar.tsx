import { useEffect } from 'react';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { langSwitch } from '../../../i18n/lang-switch';
import { usePopups } from '../../../store/popup';
import { useLayout } from '../../../store/ui';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { communityTexts } from '../../../../../src/i18n/community.ts';
import { PACKAGES_HASH } from '../../cloud/route';
import { useCloud, useCollab } from '../../cloud/state';
import { ActionButton, Isle, controlClass } from '../../ui/Isle';
import { Glyph } from '../../ui/Glyph';
import { ActionsProvider, pick, useActions } from '../actions/catalog';
import { PresenceChips } from '../PresenceChips';
import { AccountMenu } from './AccountMenu';
import { OfflineNotice } from './IsleRight';
import { OakMark } from './OakMenu';

function HomeIsles() {
  const { mobile } = useLayout();
  const collab = useCollab();
  const signedIn = useCloud((s) => s.user !== null && s.user !== undefined);
  const actions = useActions();
  const { theme, motion, lang, keys } = actions;
  /** Phones with an account have no room for the settings in the bar: they go in its menu. */
  const inMenu = mobile && collab && signedIn;
  const themeName = `${theme.name}: ${theme.value}`;
  usePageTitle();
  useEffect(() => () => usePopups.getState().show(undefined), []);

  return (
    <header className="relative z-40 flex min-w-0 items-start justify-between gap-2 bg-soft px-3 pt-3 pb-1">
      <Isle role="group" label={islesTexts().zones.file} className="min-w-0 rounded-bl-[6px]">
        <span className="grid h-10 flex-none place-items-center px-1.5 pointer-coarse:h-11">
          <OakMark />
        </span>
        <span className="truncate pr-2.5 text-[13px] font-bold">{shellTexts().common.home}</span>
      </Isle>
      <div className="relative flex-none">
        <Isle label={islesTexts().zones.people} className="rounded-br-[6px]">
          {!mobile && <PresenceChips self={!collab} />}
          {!collab && <OfflineNotice />}
          {collab && (
            <a href={PACKAGES_HASH} aria-label={communityTexts().nav.community} data-tip={communityTexts().nav.community} className={controlClass('isle')}>
              <Glyph name="star" />
            </a>
          )}
          {!inMenu && (
            <>
              <ActionButton action={theme} aria-label={themeName} data-tip={themeName} />
              <ActionButton action={motion} />
              <ActionButton action={lang} lang={langSwitch().other} />
              {!mobile && <ActionButton action={keys} />}
            </>
          )}
          <AccountMenu entries={inMenu ? pick(actions, ['theme', 'motion', 'lang']) : []} />
        </Isle>
      </div>
    </header>
  );
}

/** The top of the screens without a diagram: the list, the start screen and the login. */
export function HomeBar() {
  return (
    <ActionsProvider>
      <HomeIsles />
    </ActionsProvider>
  );
}
