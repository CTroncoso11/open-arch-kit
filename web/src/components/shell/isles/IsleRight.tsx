import { useLayout } from '../../../store/ui';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { useCollab } from '../../cloud/state';
import { ActionButton, Isle } from '../../ui/Isle';
import { useActions } from '../actions/catalog';
import { PresenceChips } from '../PresenceChips';
import { AccountMenu, RoleChip } from './AccountMenu';
import { CORNER, TIGHT_CANVAS } from './IsleLeft';
import { OfflineNotice } from './OfflineNotice';
import { ShareButton } from './ShareButton';

/** Who is here, the assistant, sharing and the account; on phones only playing and sharing. */
export function IsleRight() {
  const { mobile, canvasWidth } = useLayout();
  const collab = useCollab();
  const { play, assist } = useActions();
  return (
    <div className={`${CORNER} right-[var(--room-right)]`}>
      <div className="relative">
        <Isle label={islesTexts().zones.people} className="rounded-br-[6px]">
          {!mobile && (
            <>
              <PresenceChips self={!collab} />
              <RoleChip />
            </>
          )}
          {!collab && <OfflineNotice />}
          <ActionButton action={mobile ? play : assist} />
          <ShareButton named={!mobile && canvasWidth >= TIGHT_CANVAS} />
          {!mobile && <AccountMenu />}
        </Isle>
      </div>
    </div>
  );
}
