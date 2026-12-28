import { collabTexts } from '../../../../src/i18n/collab.ts';
import { Button } from '../ui/Button';
import { downloadText } from './AccessLostBanner';
import { HOME_HASH } from './route';

/** What this browser still had of a document that is gone, offered as a file before it is deleted. */
export interface LocalCopy {
  name: string;
  text: string;
}

interface FailureProps {
  message: string;
  copy?: LocalCopy | undefined;
  /** Missing when trying again would end the same way. */
  onRetry?: (() => void) | undefined;
}

/** What could not be opened, with the way to the list. */
export function Failure({ message, copy, onRetry }: FailureProps) {
  const t = collabTexts().app;
  const common = collabTexts().common;
  return (
    <main aria-label={t.error} className="grid min-h-0 place-items-center bg-soft px-4">
      <div role="alert" className="flex max-w-[420px] flex-col items-center gap-3 text-center">
        <p className="line-clamp-6 text-sm wrap-anywhere text-risk">{message}</p>
        {copy && (
          <>
            <p className="text-xs text-muted">{t.hadCopy}</p>
            <Button variant="primary" onClick={() => downloadText(copy.text, copy.name)}>
              {t.downloadLocal}
            </Button>
          </>
        )}
        {onRetry && <Button onClick={onRetry}>{common.retry}</Button>}
        <a href={HOME_HASH} className="text-xs font-bold text-blue underline">
          {common.backToDiagrams}
        </a>
      </div>
    </main>
  );
}
