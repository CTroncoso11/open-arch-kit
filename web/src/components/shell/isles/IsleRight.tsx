import { useLayout } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { useCollab } from '../../cloud/state';
import { ActionButton, Isle } from '../../ui/Isle';
import { useActions } from '../actions/catalog';
import { PresenceChips } from '../PresenceChips';
import { AccountMenu, RoleChip } from './AccountMenu';
import { CORNER, TIGHT_CANVAS } from './IsleLeft';
import { ShareButton } from './ShareButton';

/** Says so when the live file server is gone; while it answers there is nothing to say. */
export function OfflineNotice() {
  const online = useWorkspace((s) => s.online);
  return (
    <span className="flex flex-none items-center gap-1.5 text-xs whitespace-nowrap text-muted" aria-live="polite">
      {!online && (
        <span className="flex items-center gap-1.5 px-2">
          <span aria-hidden className="size-2 rounded-full bg-risk" />
          {shellTexts().topBar.offline}
        </span>
      )}
    </span>
  );
}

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
