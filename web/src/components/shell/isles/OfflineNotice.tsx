import { useWorkspace } from '../../../store/workspace';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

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
