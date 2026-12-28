import { useMemo, useState } from 'react';
import type { Problem, Suggestions } from 'oak-format/engine/analysis/types.js';
import { formatTooNew } from '../../store/format-support';
import { usePreview } from '../../store/preview';
import { lineAt, lineStarts } from './text-lines';
import type { Caret } from './useCaret';
import { normalize } from './useCodeText';
import { isBeingWritten, nearestWrong, wrongWords, type WrongWord } from './wrong-words';

export interface ProblemsShown {
  words: readonly WrongWord[];
  /** The one that the bar tells, by its place in `words`. */
  index: number;
  /** The bar tells this one until the caret goes to another place than `at`. */
  pick: (problem: Problem, at: number) => void;
}

/** What is wrong in the text, where it is now. `writing`: what can still go at the caret, so its word is not wrong yet. */
export function useProblems(text: string, caret: Caret | undefined, writing: Suggestions | undefined): ProblemsShown {
  const problems = usePreview((s) => s.problems);
  const analyzed = usePreview((s) => s.analyzed);
  const all = useMemo(() => (formatTooNew(text) ? [] : wrongWords(problems, analyzed === undefined ? text : normalize(analyzed), text)), [problems, analyzed, text]);
  const words = useMemo(() => {
    const shown = writing ? all.filter((word) => !isBeingWritten(word, text, writing)) : all;
    return shown.length === all.length ? all : shown;
  }, [all, text, writing]);
  const [picked, setPicked] = useState<{ problem: Problem; at: number }>();
  const index = useMemo(() => {
    const own = picked && picked.at === caret?.from ? words.findIndex(({ problem }) => problem === picked.problem) : -1;
    return own >= 0 ? own : nearestWrong(words, caret?.from, caret ? lineAt(lineStarts(text), caret.from) : 1);
  }, [words, caret, text, picked]);
  return { words, index, pick: (problem, at) => setPicked({ problem, at }) };
}
