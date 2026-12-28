import { useId, useState, type ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { TextInput } from '../ui/TextInput';
import { lookNameFrom } from './look';

const texts = inspectorTexts().styles;

interface NameFormProps {
  label: string;
  placeholder: string;
  /** Goes before the name where it is shown: the dot of a style. */
  prefix?: string;
  isTaken: (name: string) => boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
  children?: ReactNode;
  /** Other ways to go on, under the buttons. */
  more?: ReactNode;
}

/** Asks for the name of a new style or colour: any text, which becomes a name of the file. Enter saves and Esc leaves. */
export function NameForm({ label, placeholder, prefix = '', isTaken, onSave, onCancel, children, more }: NameFormProps) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string>();
  const name = lookNameFrom(typed);
  const save = (): void => {
    if (name === undefined) setProblem(texts.badName);
    else if (isTaken(name)) setProblem(texts.taken(`${prefix}${name}`));
    else onSave(name);
  };
  return (
    <form
      className="flex flex-col gap-2 rounded border border-line bg-soft p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      {children}
      <Field label={label} htmlFor={id}>
        <TextInput
          id={id}
          autoFocus
          placeholder={placeholder}
          maxLength={32}
          value={typed}
          aria-invalid={problem !== undefined}
          aria-describedby={`${id}-says`}
          onCommit={(next) => {
            setTyped(next);
            setProblem(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            e.preventDefault();
            if (e.key === 'Enter') save();
          }}
        />
      </Field>
      <div id={`${id}-says`} className="text-[11px] leading-4 empty:hidden">
        {problem !== undefined ? (
          <p role="alert" className="m-0 text-risk">
            {problem}
          </p>
        ) : (
          name !== undefined && name !== typed && <p className="m-0 text-muted">{texts.willBe(`${prefix}${name}`)}</p>
        )}
      </div>
      <div className="flex gap-1.5">
        <Button type="submit" variant="primary" className="flex-1">
          {texts.save}
        </Button>
        <Button className="flex-1" onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
      {more}
    </form>
  );
}
