import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent } from 'react';
import type { Fix } from 'oak-format/engine/analysis/types.js';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import type { SourceFormat } from '../../api/schemas';
import { flushCollab, undoable, useCodec, useDoc, useEditable, type HistoryMode } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { isCoarse } from '../../store/ui';
import { reportTextCursor, useTextCursors } from '../../sync/text-cursor-store';
import { markLineOf, revealLine } from './caret';
import { codeLines, gutterLines } from './code-lines';
import { CodeGutter } from './CodeGutter';
import { ColorAtText } from './ColorAtText';
import { FrameCaption } from './FrameCaption';
import { textTones, type CodeMode } from './highlight';
import { LineBands } from './LineBands';
import { asOne, mended } from './mend';
import { KeyRow, KeyTools } from './parts/KeyRow';
import { MenuTray } from './parts/MenuTray';
import { NumberBar } from './parts/NumberBar';
import { ProblemBar } from './parts/ProblemBar';
import { optionId } from './parts/SuggestionPopup';
import { useFrameAtCaret } from './play';
import { PopupAtCaret } from './PopupAtCaret';
import { RemoteCarets } from './RemoteCarets';
import { lineAt, lineStarts, lineTextAt } from './text-lines';
import { spaced } from './typing';
import { useCaret } from './useCaret';
import { useCodeKeys } from './useCodeKeys';
import { useCodePlay } from './useCodePlay';
import { normalize, useCodeText } from './useCodeText';
import { useColorAt } from './useColorAt';
import { useNumberAtCaret } from './useNumberAtCaret';
import { usePairs } from './usePairs';
import { usePatchedLines } from './usePatchedLines';
import { useProblems } from './useProblems';
import { useScrollLayers } from './useScrollLayers';
import { useSuggestions } from './useSuggestions';
import { useTextMetrics } from './useTextMetrics';
import { useWritingRoom } from './useWritingRoom';
import { wrongLines, wrongPieces } from './wrong-words';

/** A phone brings the page nearer to write in letters of less than 16 px. */
const LETTERS =
  'm-0 px-2.5 py-3 font-mono text-[15px] leading-[26px] font-medium tracking-normal whitespace-pre [font-kerning:none] [font-synthesis-weight:none] [font-variant-ligatures:none] [tab-size:2] pointer-coarse:text-[16px]';
const LAYER = `absolute inset-0 size-full [scrollbar-gutter:stable] ${LETTERS}`;
/** On a desktop the bars are islands; on a phone they go from side to side, over the keyboard. */
const BAR = 'flex-none pointer-fine:mx-3 pointer-fine:mb-3 pointer-fine:overflow-hidden pointer-fine:rounded-[16px_16px_16px_6px]';

const MODE: Record<SourceFormat, CodeMode> = { json: 'json', oak: 'oak', mermaid: 'plain', d2: 'plain', structurizr: 'plain', excalidraw: 'plain' };

const t = collabTexts().code;
const ARIA: Record<CodeMode, string> = { json: t.jsonLabel, oak: t.oakLabel, plain: t.importedLabel };

interface Written {
  /** Where the caret goes; after what is written, when it is missing. */
  caret?: number;
  /** How many letters before the caret are selected. */
  select?: number;
  step?: HistoryMode;
}

/** `startAt`: the line, from 0, where the keyboard goes when it opens. */
export function CodeEditor({ startAt }: { startAt?: number | undefined }) {
  const mode = MODE[useCodec().format];
  const isOak = mode === 'oak';
  const isEditable = useEditable();
  const page = useDoc((s) => s.page);
  const canUndo = useDoc(undoable);
  const selection = useSelection((s) => s.selection);
  const cursors = useTextCursors((s) => s.cursors);
  const isFinger = isCoarse();

  const area = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { mirror, metrics } = useTextMetrics();
  const { layers, follow } = useScrollLayers(area);
  const { caret, readCaret, forgetCaret } = useCaret(area);
  /** The text has the focus. */
  const [isWriting, setWriting] = useState(false);
  /** The search of the menu has it, on a phone. */
  const [isSeeking, setSeeking] = useState(false);
  /** The text or one of its bars has it. */
  const [isInside, setInside] = useState(false);

  const onShown = useCallback(
    (isNew: boolean): void => {
      if (isNew) forgetCaret();
      else if (document.activeElement === area.current) readCaret();
      follow();
    },
    [forgetCaret, readCaret, follow],
  );
  const { text, onInput, put } = useCodeText(area, { onShown });
  const starts = useMemo(() => lineStarts(text), [text]);
  const lines = useMemo(() => text.split('\n'), [text]);
  const caretLine = caret ? lineAt(starts, caret.from) : 0;
  const point = caret && caret.from === caret.to ? caret.from : undefined;

  const hints = useSuggestions(text, (isWriting || isSeeking) && isEditable ? point : undefined, mode);
  const offered = isFinger || hints.isAsked ? hints.found : undefined;
  const { words, index, pick: pickProblem } = useProblems(text, caret, offered);
  const wrong = words[index];
  const isLineWrong = wrong !== undefined && wrong.line === caretLine;
  const { targets, running, playing, toggle, playSoon } = useCodePlay(text, page, isOak);
  const moved = useNumberAtCaret({ area, text, at: isOak && isEditable ? point : undefined, isTaken: isLineWrong, page, put, play: playSoon });
  const color = useColorAt({ area, mirror, metrics, text, isEnabled: isOak && isEditable, put });
  const shown = color.open || (moved && !hints.isChosen) ? undefined : offered;
  const isPopupOpen = shown !== undefined && !isFinger;
  const frame = useFrameAtCaret(text, isOak && isInside ? point : undefined);
  /** Nothing is written in the line, so the letters of the menu go to a field of their own. */
  const isSearchable = isOak && (isSeeking || (point !== undefined && lineTextAt(text, point).line.trim() === ''));
  const isTrayOpen = isFinger && !color.open && (shown !== undefined || isSeeking);
  useWritingRoom(isWriting || isSeeking);

  const wrongIn = useMemo(() => wrongLines(words), [words]);
  const tones = useMemo(() => textTones(text, mode), [text, mode]);
  const letters = usePatchedLines<HTMLElement>(useMemo(() => codeLines(lines, tones, wrongPieces(words, text)), [lines, tones, words, text]));
  const numbers = useMemo(() => gutterLines(lines.length, wrongIn), [lines.length, wrongIn]);
  const mark = useMemo(() => markLineOf(text, selection, mode), [text, selection, mode]);

  const reveal = useCallback(
    (offset: number): void => {
      if (!area.current) return;
      revealLine(area.current, lineAt(lineStarts(area.current.value), offset), metrics);
      follow();
    },
    [metrics, follow],
  );

  useEffect(() => {
    if (!area.current || document.activeElement === area.current || mark === 0) return;
    revealLine(area.current, mark, metrics);
    follow();
    // Only when something else is selected: writing does not move what is in sight.
  }, [selection, mode, metrics, follow]);

  useEffect(() => {
    const ta = area.current;
    if (!ta || startAt === undefined) return;
    const end = (lineStarts(ta.value)[startAt + 1] ?? ta.value.length + 1) - 1;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(end, end);
    readCaret();
    reveal(end);
    // Only when it opens.
  }, []);

  // The keyboard of a phone leaves less height, and the line that is being written has to be in it.
  useEffect(() => {
    const ta = area.current;
    if (!ta || !(isWriting || isSeeking) || typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(() => reveal(ta.selectionEnd));
    sizes.observe(ta);
    return () => sizes.disconnect();
  }, [isWriting, isSeeking, reveal]);

  const { ask } = hints;
  /** The caret is where something was just written: the list follows it. */
  const onWritten = useCallback((): void => {
    readCaret();
    if (area.current) ask(area.current.selectionStart);
  }, [readCaret, ask]);
  const write = (from: number, to: number, insert: string, { caret: at = from + insert.length, select = 0, step }: Written = {}): void => {
    put(from, to, insert, step);
    area.current?.setSelectionRange(at - select, at);
    onWritten();
  };
  const dismiss = (): void => {
    if (area.current) hints.dismiss({ text: area.current.value, at: area.current.selectionStart });
  };
  const type = (insert: string, back = 0): void => {
    const ta = area.current;
    if (ta) write(ta.selectionStart, ta.selectionEnd, insert, { caret: ta.selectionStart + insert.length - back });
  };

  const toText = (): void => area.current?.focus({ preventScroll: true });
  const accept = (i: number, way?: number): void => {
    const item = shown?.items[i];
    if (!shown || !item) return;
    const { from, to } = shown;
    if (isSeeking) toText();
    if (item.into) {
      // What was written only looked for it.
      if (item.into !== 'all' && to > from) write(from, to, '');
      hints.enter(item);
      return;
    }
    const { insert, back = 0, select = 0, also = [], isAway, more } = item.ways?.[way ?? item.way ?? 0] ?? item;
    const own = { from, to, insert };
    const made = asOne(text, [own, ...also], isAway ? (also[0] ?? own) : own);
    hints.leave();
    write(made.from, made.to, made.insert, { caret: made.caret - back, select, step: 'push' });
    if (!more) dismiss();
    reveal(made.caret);
  };

  const mend = (fix: Fix): void => {
    const { analyzed } = usePreview.getState();
    const ta = area.current;
    // The text changed after it was read: its new problems are on their way.
    if (!ta || analyzed === undefined || normalize(analyzed) !== ta.value) return;
    const change = mended(analyzed, fix, ta.selectionStart);
    if (!change) return;
    write(change.from, change.to, change.insert, { caret: change.caret, step: 'push' });
    dismiss();
    reveal(change.caret);
  };

  const goTo = (i: number, takesFocus: boolean): void => {
    const word = words[i];
    const ta = area.current;
    if (!word || !ta) return;
    if (takesFocus) ta.focus({ preventScroll: true });
    ta.setSelectionRange(word.from, word.to);
    readCaret();
    pickProblem(word.problem, word.from);
    reveal(word.from);
  };

  const onKeyDown = useCodeKeys({
    isEditable,
    isOak,
    list: isPopupOpen ? hints : undefined,
    ask: () => {
      readCaret();
      if (area.current) ask(area.current.selectionStart, true);
    },
    pick: () => accept(hints.active, hints.way),
    dismiss,
    type,
  });
  usePairs(area, isOak && isEditable, onWritten);

  const tools = {
    canUndo,
    onIndent: () => {
      const { start } = lineTextAt(text, caret?.from ?? 0);
      write(start, start, '  ', { caret: (caret?.from ?? 0) + 2 });
    },
    onUndo: () => useDoc.getState().undo(),
    onHide: () => area.current?.blur(),
  };

  // The list hides the problem under it. Over a keyboard there is no room for both: the one of another line waits.
  const isBarShown = wrong !== undefined && !moved && !color.open && !isSeeking && !(shown && isLineWrong !== isFinger);
  return (
    <div
      data-keeps-keyboard
      className="flex min-h-0 flex-1 flex-col"
      onFocus={() => setInside(true)}
      onBlur={(e: FocusEvent) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setInside(false)}
    >
      <div className="relative flex min-h-0 flex-1 bg-white">
        <CodeGutter lines={numbers} metrics={metrics} targets={targets} playing={playing} toggle={toggle} isWrong={(line) => wrongIn.has(line)} layerRef={layers.gutter} />
        <div className="relative min-w-0 flex-1">
          <LineBands metrics={metrics} caret={isInside ? caretLine : 0} mark={mark} running={running} layerRef={layers.bands} />
          <pre ref={layers.letters} aria-hidden="true" className={`${LAYER} pointer-events-none overflow-hidden text-ink`}>
            <code ref={letters} className="block w-max min-w-full pr-12 pb-12 [font:inherit]" />
          </pre>
          <textarea
            ref={area}
            wrap="off"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={ARIA[mode]}
            readOnly={!isEditable}
            aria-readonly={!isEditable}
            role="combobox"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={isPopupOpen}
            aria-activedescendant={isPopupOpen ? optionId(listId, hints.active) : undefined}
            onInput={() => {
              onInput();
              onWritten();
            }}
            onKeyDown={onKeyDown}
            onScroll={follow}
            onFocus={() => {
              setWriting(true);
              if (isSeeking) hints.seek('');
              setSeeking(false);
              readCaret();
            }}
            onBlur={(e) => {
              setWriting(false);
              if (search.current && e.relatedTarget === search.current) setSeeking(true);
              else hints.rest();
              flushCollab();
              reportTextCursor(undefined);
            }}
            onMouseDown={hints.rest}
            className={`${LAYER} z-[1] resize-none overflow-auto overscroll-contain bg-transparent text-transparent caret-brand outline-none [-webkit-text-fill-color:transparent] selection:bg-ember/35 selection:[-webkit-text-fill-color:transparent]`}
          />
          <div ref={mirror} aria-hidden="true" className={`${LAYER} pointer-events-none invisible overflow-hidden`} />
          {cursors.length > 0 && <RemoteCarets text={text} cursors={cursors} metrics={metrics} innerRef={layers.carets} onShown={follow} />}
          {isPopupOpen && (
            <PopupAtCaret id={listId} menu={shown} active={hints.active} way={hints.way} isDeep={hints.isDeep} area={area} mirror={mirror} metrics={metrics} onPick={accept} onPoint={hints.point} onBack={hints.back} />
          )}
          {!isFinger && <ColorAtText color={color} area={area} mirror={mirror} metrics={metrics} />}
        </div>
      </div>
      {isFinger && <ColorAtText color={color} area={area} mirror={mirror} metrics={metrics} />}
      {isBarShown && (
        <div className={BAR}>
          <ProblemBar problem={isEditable ? wrong.problem : { ...wrong.problem, fixes: [] }} index={index} count={words.length} onFix={mend} onGo={() => goTo(index, true)} onNext={() => goTo((index + 1) % words.length, false)} />
        </div>
      )}
      {moved && !color.open && (
        <div className={BAR} onFocus={(e) => isFinger && e.relatedTarget === area.current && area.current?.focus({ preventScroll: true })}>
          <NumberBar label={moved.number.label} text={moved.said} value={moved.number.value} min={moved.number.min} max={moved.number.max} step={moved.number.step} onChange={moved.change} onEnd={moved.end} />
        </div>
      )}
      {isTrayOpen && (
        <MenuTray
          menu={shown}
          isDeep={hints.isDeep}
          onPick={accept}
          onBack={hints.back}
          {...(isSearchable
            ? {
                search: {
                  query: hints.query,
                  isOn: isSeeking,
                  field: search,
                  onSeek: hints.seek,
                  onFocus: () => setSeeking(true),
                  onBlur: (e) => {
                    if (e.relatedTarget === area.current) return;
                    setSeeking(false);
                    hints.rest();
                  },
                  onDone: toText,
                  tools: <KeyTools {...tools} />,
                },
              }
            : {})}
        />
      )}
      {isFinger && isWriting && isEditable && !(isTrayOpen && isSearchable) && <KeyRow {...tools} onInsert={(insert, back) => type(spaced(text, caret?.from ?? 0, insert), back)} />}
      {frame !== undefined && <FrameCaption text={frame} />}
    </div>
  );
}
