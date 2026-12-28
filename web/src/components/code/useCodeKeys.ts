import type { KeyboardEvent } from 'react';
import { useDoc } from '../../store/doc';
import { opensBlock } from './oak-indent';
import { lineTextAt } from './text-lines';
import type { SuggestionState } from './useSuggestions';

const STEP = '  ';

interface Options {
  isEditable: boolean;
  isOak: boolean;
  /** The list that the arrows move in, while it is open. */
  list: SuggestionState | undefined;
  ask: () => void;
  pick: () => void;
  dismiss: () => void;
  /** Writes in the place of what is selected. */
  type: (text: string) => void;
}

/** The new line with the indent of the one before, and one more level after what opens a block. */
function newLine(text: string, at: number, isOak: boolean): string {
  const { start } = lineTextAt(text, at);
  const before = text.slice(start, at);
  const indent = /^\s*/.exec(before)?.[0] ?? '';
  return `\n${indent}${/[[{]\s*$/.test(before) || (isOak && opensBlock(text, at)) ? STEP : ''}`;
}

function used(e: KeyboardEvent): true {
  e.preventDefault();
  return true;
}

/** What the keys do in the code, besides writing their letter. */
export function useCodeKeys({ isEditable, isOak, list, ask, pick, dismiss, type }: Options): (e: KeyboardEvent<HTMLTextAreaElement>) => void {
  /** True when the open list used the key. */
  const onListKey = (e: KeyboardEvent<HTMLTextAreaElement>, open: SuggestionState, isPlain: boolean): boolean => {
    const { value, selectionStart: at } = e.currentTarget;
    const isEmptyLine = value.slice(lineTextAt(value, at).start, at).trim() === '';
    const isUnwritten = open.found?.prefix === '';
    if (e.key === 'ArrowDown') open.move(1);
    else if (e.key === 'ArrowUp') open.move(-1);
    // In an empty line nobody started a word: Enter leaves one more line, unless something of the list was chosen.
    else if (isPlain && (e.key === 'Tab' || (e.key === 'Enter' && (!isEmptyLine || open.isChosen)))) pick();
    else if (isPlain && e.key === 'ArrowRight' && open.found?.items[open.active]?.into) pick();
    else if (isPlain && e.key === 'ArrowRight' && open.turn(1)) return used(e);
    else if (isPlain && e.key === 'ArrowLeft' && (open.turn(-1) || (isUnwritten && open.back()))) return used(e);
    else if (isPlain && e.key === 'Backspace' && isUnwritten && open.back()) return used(e);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      if (!open.back()) dismiss();
    } else {
      // The caret still moves: the key is not used up.
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) open.rest();
      return false;
    }
    return used(e);
  };

  return (e) => {
    // 229: some browsers report a key of a composition only this way.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const ta = e.currentTarget;
    const isMod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (isMod && !e.altKey && key === 's') {
      e.preventDefault();
      e.stopPropagation();
      void useDoc.getState().persist();
      return;
    }
    if (isMod && !e.altKey && (key === 'z' || key === 'y')) {
      e.preventDefault();
      e.stopPropagation();
      if (!isEditable) return;
      dismiss();
      const doc = useDoc.getState();
      if (key === 'y' || e.shiftKey) doc.redo();
      else doc.undo();
      return;
    }
    const isPlain = !e.shiftKey && !isMod && !e.altKey;
    if (list && onListKey(e, list, isPlain)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      ta.blur();
      return;
    }
    if (!isEditable) return;
    if (isMod && e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      ask();
    } else if (isPlain && (e.key === 'Tab' || e.key === 'Enter')) {
      e.preventDefault();
      type(e.key === 'Tab' ? STEP : newLine(ta.value, ta.selectionStart, isOak));
    }
  };
}
