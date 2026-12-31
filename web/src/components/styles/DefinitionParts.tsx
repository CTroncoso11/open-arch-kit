import { useEffect, useRef, type ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { useUi } from '../../store/ui';
import { Section } from '../inspector/InspectorParts';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Glyph } from '../ui/Glyph';
import { TextInput } from '../ui/TextInput';
import { lookNameFrom, type StyleLevel } from './look';

const texts = inspectorTexts().styles;

interface DefinitionHeadProps {
  name: string;
  back: string;
  /** Said in a file with pages. */
  level: StyleLevel | undefined;
  sample?: ReactNode;
  onBack: () => void;
}

/** The top of the editor of one definition: the way back, which gets the keyboard, and its name. */
export function DefinitionHead({ name, back, level, sample, onBack }: DefinitionHeadProps) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div className="flex items-center gap-2 px-3.5">
      <Button ref={button} onClick={onBack} aria-label={back} title={back} className="px-2">
        <Glyph name="left" className="size-4" />
      </Button>
      {sample}
      <b className="min-w-0 truncate text-[13px] text-navy">{name}</b>
      {level && <span className="ml-auto flex-none text-[11px] text-muted">{texts.levels[level]}</span>}
    </div>
  );
}

interface NameFieldProps {
  id: string;
  label: string;
  value: string;
  /** Gives the new name to the definition and to what uses it. */
  onRename: (name: string) => void;
}

/** The name of a definition: any text, which becomes a name of the file. */
export function DefinitionName({ id, label, value, onRename }: NameFieldProps) {
  const rename = (typed: string): void => {
    const name = lookNameFrom(typed);
    if (name === undefined) useUi.getState().notify(texts.badName, 'bad');
    else if (name !== value) onRename(name);
  };
  return (
    <Field label={label} htmlFor={id}>
      <TextInput id={id} mode="blur" maxLength={40} title={texts.renameHint} value={value} onCommit={rename} />
    </Field>
  );
}

/** Where a definition is in use, at the end of its editor. */
export function UsedIn({ title, places, none }: { title: string; places: readonly string[]; none: string }) {
  return (
    <Section id="usedIn" title={title}>
      <p className="m-0 text-xs leading-[1.55] break-words text-muted">{places.length > 0 ? places.join(', ') : none}</p>
    </Section>
  );
}
