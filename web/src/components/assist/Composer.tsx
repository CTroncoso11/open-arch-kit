import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { connectionOf, useAssist } from '../../store/assist';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { scrollSideways } from '../ui/scroll-sideways';
import { QUICK_ACTIONS, type QuickAction } from './actions';
import { Line, Mark } from './marks';
import { PICTURES_MAX, pastedPictures } from './pictures';
import { Thumbs } from './Thumbs';
import type { Pictures } from './usePictures';

const NOTE = 'text-[11px] leading-4 break-words pointer-coarse:text-[13px]';

interface QuickActionsProps {
  /** In one row that goes sideways, to leave the room to the conversation. */
  isRow: boolean;
  disabled: boolean;
  onPick: (action: QuickAction) => void;
}

function QuickActions({ isRow, disabled, onPick }: QuickActionsProps) {
  return (
    <div onWheel={scrollSideways} className={`-mx-3 flex flex-none gap-1.5 px-3 max-sm:overflow-x-auto max-sm:[scrollbar-width:none] ${isRow ? 'overflow-x-auto [scrollbar-width:none]' : 'sm:flex-wrap'}`}>
      {QUICK_ACTIONS.map((a) => (
        <Button key={a.label} className="h-6 flex-none px-2 text-[11px]" disabled={disabled} onClick={() => onPick(a)}>
          {a.label}
        </Button>
      ))}
    </div>
  );
}

function PictureButton({ onFiles, disabled }: { onFiles: (files: readonly File[]) => void; disabled: boolean }) {
  const t = collabTexts().assist.pictures;
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton label={t.add} variant="ghost" disabled={disabled} className="flex-none" onClick={() => input.current?.click()}>
        <Line name="picture" className="size-[18px]" />
      </IconButton>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t.add}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          // The same file can be chosen again after it was taken away.
          e.target.value = '';
        }}
      />
    </>
  );
}

function ModelButton({ onOpen }: { onOpen: () => void }) {
  const service = useAssist((s) => s.settings.service);
  const model = useAssist((s) => connectionOf(s.settings, s.keys).model);
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      title={collabTexts().assist.settings}
      onClick={onOpen}
      className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-xl px-1.5 py-1 text-[11px] text-blue hover:bg-soft focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:text-[13px]"
    >
      <Mark id={service} className="size-3.5" />
      <span className="truncate">{model}</span>
    </button>
  );
}

interface ComposerProps {
  box: RefObject<HTMLTextAreaElement | null>;
  prompt: string;
  setPrompt: (prompt: string) => void;
  pictures: Pictures;
  selection: readonly string[];
  /** Why nothing can be asked now. */
  blocked: string | undefined;
  isBusy: boolean;
  /** Something of the answer came already. */
  hasBegun: boolean;
  isReady: boolean;
  isStarted: boolean;
  onSend: (prompt: string) => void;
  onQuick: (action: QuickAction) => void;
  onConnect: () => void;
}

/** Where a person writes what they want, with the images that go with it. */
export function Composer({ box, prompt, setPrompt, pictures, selection, blocked, isBusy, hasBegun, isReady, isStarted, onSend, onQuick, onConnect }: ComposerProps) {
  const t = collabTexts().assist;
  const foot = useRef<HTMLElement>(null);
  const hasPictures = pictures.list.length > 0;
  const isEmpty = prompt.trim() === '' && !hasPictures;
  // On a half-open sheet the images push down the box and the button that sends them.
  useEffect(() => {
    if (pictures.list.length > 0 || pictures.problems.length > 0) foot.current?.scrollIntoView({ block: 'end' });
  }, [pictures.list, pictures.problems]);
  const send = (): void => onSend(prompt);
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!isBusy) send();
  };
  return (
    <footer ref={foot} className="flex flex-none flex-col gap-2 border-t border-line px-3 py-2.5">
      {!isBusy && !hasPictures && <QuickActions isRow={isStarted} disabled={blocked !== undefined} onPick={onQuick} />}
      {selection.length > 0 && (
        <p title={selection.join(', ')} className={`truncate text-muted ${NOTE}`}>
          {t.selection(selection.join(', '))}
        </p>
      )}
      {blocked && <p className={`text-prop ${NOTE}`}>{blocked}</p>}
      <Thumbs images={pictures.list} onRemove={pictures.remove} />
      <div role="status" className={`empty:hidden ${NOTE}`}>
        {pictures.isReading && <p className="text-muted">{t.pictures.reading}</p>}
        {pictures.problems.map((problem) => (
          <p key={problem} className="text-risk">
            {problem}
          </p>
        ))}
      </div>
      <textarea
        ref={box}
        data-closes
        aria-label={t.requestLabel}
        rows={3}
        enterKeyHint="send"
        value={prompt}
        placeholder={t.requestPlaceholder}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          const files = pastedPictures(e.clipboardData);
          if (files.length === 0) return;
          e.preventDefault();
          void pictures.add(files);
        }}
        className={`${INPUT} [field-sizing:content] max-h-40 min-h-[62px] resize-none leading-normal max-sm:h-[52px] max-sm:min-h-[52px]`}
      />
      <div className="flex items-center gap-1">
        <PictureButton disabled={blocked !== undefined || pictures.list.length >= PICTURES_MAX} onFiles={(files) => void pictures.add(files)} />
        <span className="flex min-w-0 flex-1">{isReady && <ModelButton onOpen={onConnect} />}</span>
        {isBusy ? (
          // The second press of a double one on «send» would stop what it sent. Once something came, it is a person who wants to stop it.
          <Button key="stop" className="min-w-[72px]" onClick={(e) => (e.detail < 2 || hasBegun) && useAssist.getState().cancel()}>
            <Glyph name="stop" className="size-3.5" />
            {t.stop}
          </Button>
        ) : (
          <Button key="send" variant="primary" className="min-w-[72px]" disabled={blocked !== undefined || isEmpty || pictures.isReading} onClick={send}>
            {t.send}
          </Button>
        )}
      </div>
      <p className="text-[10px] text-muted pointer-coarse:hidden">{t.keys}</p>
    </footer>
  );
}
