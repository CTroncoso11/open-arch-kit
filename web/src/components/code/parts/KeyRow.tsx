import type { ReactNode } from 'react';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';
import { Glyph } from '../../ui/Glyph';
import { KEEPS_FOCUS } from './keep-focus';

interface Symbol {
  shown: string;
  name: 'arrowKey' | 'bracketsKey' | 'quotesKey' | 'colonKey';
  text: string;
  /** How many letters before the end of `text` the caret stays. */
  back: number;
}

/** What a phone keyboard hides two taps away. */
const SYMBOLS: readonly Symbol[] = [
  { shown: '->', name: 'arrowKey', text: '-> ', back: 0 },
  { shown: '[ ]', name: 'bracketsKey', text: '[]', back: 1 },
  { shown: '" "', name: 'quotesKey', text: '""', back: 1 },
  { shown: ':', name: 'colonKey', text: ': ', back: 0 },
];

interface KeyProps {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}

const Key = ({ label, disabled, onPress, children }: KeyProps) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    {...KEEPS_FOCUS}
    onClick={onPress}
    className="grid h-11 min-w-0 flex-1 cursor-pointer place-items-center rounded-[13px] border border-line font-mono text-base font-bold whitespace-pre text-ink transition-colors select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand active:enabled:bg-ember active:enabled:text-on-ember disabled:cursor-default disabled:opacity-35 motion-reduce:transition-none"
  >
    {children}
  </button>
);

interface KeyToolsProps {
  onIndent: () => void;
  onUndo: () => void;
  onHide: () => void;
  canUndo: boolean;
}

/** The keys that write no letter. */
export function KeyTools({ onIndent, onUndo, onHide, canUndo }: KeyToolsProps) {
  const texts = codePartsTexts();
  return (
    <>
      <Key label={texts.indent} onPress={onIndent}>
        <Glyph name="nest" />
      </Key>
      <Key label={texts.undo} disabled={!canUndo} onPress={onUndo}>
        <Glyph name="undo" />
      </Key>
      <Key label={texts.hideKeyboard} onPress={onHide}>
        <Glyph name="chevron" />
      </Key>
    </>
  );
}

interface KeyRowProps extends KeyToolsProps {
  onInsert: (text: string, back: number) => void;
}

/** The keys of Oak over the keyboard of a phone. */
export function KeyRow({ onInsert, ...tools }: KeyRowProps) {
  const texts = codePartsTexts();
  return (
    <div role="group" aria-label={texts.keys} className="flex flex-none gap-1.5 bg-white px-2.5 py-2">
      {SYMBOLS.map(({ shown, name, text, back }) => (
        <Key key={name} label={texts[name]} onPress={() => onInsert(text, back)}>
          {shown}
        </Key>
      ))}
      <KeyTools {...tools} />
    </div>
  );
}
