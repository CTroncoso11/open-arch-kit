import { useAssist, type AssistEntry } from '../../store/assist';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { Button } from '../ui/Button';
import { AssistPreview } from './AssistPreview';
import { PROSE } from './prose';
import { Spend } from './Spend';
import { StepList, WORKING } from './StepList';
import { Thumbs } from './Thumbs';

function Request({ entry: { prompt, images, selection }, isQuiet }: { entry: AssistEntry; isQuiet: boolean }) {
  const t = collabTexts().assist;
  return (
    <div className="flex max-w-[88%] min-w-0 flex-col items-end gap-1 self-end">
      <span className="sr-only">{t.you}</span>
      <Thumbs images={images} />
      <p className={`rounded-[14px_14px_5px_14px] bg-ink/6 px-3 py-2 ${isQuiet ? 'text-muted' : 'text-ink'} ${PROSE}`}>{prompt}</p>
      {selection.length > 0 && (
        <p className="line-clamp-2 text-right text-[11px] leading-4 break-words text-muted pointer-coarse:text-[13px]">{t.about(selection.join(', '))}</p>
      )}
    </div>
  );
}

/** The work before the answer: its steps, and what it writes as it comes. */
function Working({ entry: { steps, said } }: { entry: AssistEntry }) {
  const isBetweenSteps = said === '' && steps.at(-1)?.state !== 'running';
  return (
    <>
      <StepList steps={steps} isWorking />
      {isBetweenSteps && (
        <p className="flex items-center gap-1.5 text-xs leading-4 text-ink pointer-coarse:text-[13px]">
          {WORKING}
          {collabTexts().assist.thinking}
        </p>
      )}
      {said !== '' && <p className={`text-ink ${PROSE}`}>{said}</p>}
    </>
  );
}

function Failed({ entry, canRetry }: { entry: AssistEntry; canRetry: boolean }) {
  return (
    <>
      <StepList steps={entry.steps} isWorking={false} />
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-xs leading-normal break-words whitespace-pre-wrap text-risk pointer-coarse:text-[13px]">
          {entry.error}
        </p>
        {canRetry && <Button onClick={() => void useAssist.getState().ask(entry.prompt, entry.images)}>{collabTexts().common.retry}</Button>}
      </div>
    </>
  );
}

/** From another visit: only its words, and what the person did with the change. */
function Past({ entry: { said, outcome } }: { entry: AssistEntry }) {
  const t = collabTexts().preview;
  return (
    <>
      <p className={`text-muted ${PROSE}`}>{said}</p>
      {(outcome === 'applied' || outcome === 'discarded') && <p className="text-[11px] leading-4 text-muted pointer-coarse:text-[13px]">{t[outcome]}</p>}
    </>
  );
}

function Answer({ entry, isLast }: { entry: AssistEntry; isLast: boolean }) {
  switch (entry.status) {
    case 'pending':
      return <Working entry={entry} />;
    case 'error':
      return <Failed entry={entry} canRetry={isLast} />;
    case 'past':
      return <Past entry={entry} />;
    default:
      return (
        <>
          <StepList steps={entry.steps} isWorking={false} />
          <AssistPreview entry={entry} />
        </>
      );
  }
}

/** What the person asked, and what came of it. */
export function EntryCard({ entry, isLast }: { entry: AssistEntry; isLast: boolean }) {
  const isQuiet = entry.status === 'past' || entry.status === 'discarded';
  return (
    <li data-entry={entry.status} className="flex flex-col gap-2.5">
      <Request entry={entry} isQuiet={isQuiet} />
      <div className="flex min-w-0 flex-col gap-2.5">
        <span className="sr-only">{collabTexts().assist.answer}</span>
        <Answer entry={entry} isLast={isLast} />
        {entry.status !== 'pending' && entry.status !== 'past' && (
          <p className="flex text-[11px] leading-4 empty:hidden pointer-coarse:text-xs">
            <Spend entries={[entry]} what="answer" />
          </p>
        )}
      </div>
    </li>
  );
}
