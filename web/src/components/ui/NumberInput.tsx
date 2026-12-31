import { useRef, type ComponentProps } from 'react';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import { readNumber, writeNumber } from '../../spec/number-text';
import { useUi } from '../../store/ui';
import { TextInput } from './TextInput';

interface NumberInputProps extends Omit<ComponentProps<typeof TextInput>, 'value' | 'onCommit' | 'onDraft' | 'onFocusChange' | 'inputMode'> {
  value: number | undefined;
  /** The language the number is written in: that of the drawing where it is shown. */
  lang: DrawLang;
  onCommit: (value: number) => void;
  /** The field was left empty. Without it, that is not a value. */
  onEmpty?: () => void;
}

/** A number that is typed as the drawing writes it. What cannot be read for sure is not written: it is said when the field is left, and the number of before comes back. */
export function NumberInput({ value, lang, onCommit, onEmpty, ...rest }: NumberInputProps) {
  const visit = useRef<{ start: number | undefined; typed?: string }>({ start: value });
  const finish = (): void => {
    const { start, typed } = visit.current;
    if (typed === undefined) return;
    const read = readNumber(typed, lang);
    if (read.kind === 'number' || read.kind === 'empty') return;
    if (rest.mode !== 'blur' && start !== undefined && start !== value) onCommit(start);
    const t = shellTexts().numbers;
    useUi.getState().notify(read.kind === 'ambiguous' ? t.ambiguous(typed, read.whole, read.decimal) : t.unreadable(typed, writeNumber(1234.5, lang)), 'bad');
  };
  return (
    <TextInput
      {...rest}
      inputMode="decimal"
      value={value === undefined ? '' : writeNumber(value, lang)}
      onDraft={(typed) => {
        visit.current.typed = typed;
      }}
      onCommit={(text) => {
        const read = readNumber(text, lang);
        if (read.kind === 'number') onCommit(read.value);
        else if (read.kind === 'empty') onEmpty?.();
      }}
      onFocusChange={(isFocused) => {
        if (isFocused) visit.current = { start: value };
        else finish();
      }}
      onKeyDown={(e) => {
        // Escape takes back what was typed: there is nothing to say of it.
        if (e.key === 'Escape' && rest.mode === 'blur') delete visit.current.typed;
        rest.onKeyDown?.(e);
      }}
    />
  );
}
