import { useEffect, type RefObject } from 'react';
import { insertText } from './caret';
import { isEmptyPair, typedPair } from './typing';

/** What opens closes by itself, with any keyboard: the one of a phone does not tell its keys, only what it is going to write. */
export function usePairs(area: RefObject<HTMLTextAreaElement | null>, isOn: boolean, onMoved: () => void): void {
  useEffect(() => {
    const ta = area.current;
    if (!ta || !isOn) return;
    const onBeforeInput = (e: InputEvent): void => {
      const { value, selectionStart: at, selectionEnd } = ta;
      if (e.isComposing || !e.cancelable || at !== selectionEnd) return;
      if (e.inputType === 'deleteContentBackward' && isEmptyPair(value, at)) {
        e.preventDefault();
        ta.setSelectionRange(at - 1, at + 1);
        insertText(ta, '');
      } else if (e.inputType === 'insertText' && e.data?.length === 1) {
        const typed = typedPair(value, at, e.data);
        if (!typed) return;
        e.preventDefault();
        if (typed !== 'over') insertText(ta, typed.text);
        const next = at + 1;
        ta.setSelectionRange(next, next);
      } else return;
      onMoved();
    };
    ta.addEventListener('beforeinput', onBeforeInput);
    return () => ta.removeEventListener('beforeinput', onBeforeInput);
  }, [area, isOn, onMoved]);
}
