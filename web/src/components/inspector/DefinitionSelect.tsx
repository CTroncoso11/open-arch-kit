import type { ReactNode } from 'react';
import { LinkButton } from '../ui/LinkButton';
import { Select, type SelectOption } from '../ui/Select';
import { Row } from './ToggleGroup';

interface DefinitionSelectProps {
  id: string;
  label: string;
  note?: ReactNode;
  /** What the file has, by name. */
  names: readonly SelectOption[];
  /** Other choices, before the names. */
  others?: readonly SelectOption[];
  /** The name in use, also when the file does not have it. */
  value: string | undefined;
  /** The choice that takes the name out. */
  blank: string;
  /** Said when the file has none to choose. */
  empty: string;
  missing: (name: string) => string;
  see: string;
  onSee: () => void;
  onChange: (name: string | undefined) => void;
}

/** Picks something that the file defines with a name (an animation, a packet), and leads to the panel where they are made. */
export function DefinitionSelect({ id, label, note, names, others = [], value, blank, empty, missing, see, onSee, onChange }: DefinitionSelectProps) {
  const options = [...others, ...names];
  const lost = value !== undefined && !options.some((option) => option.value === value);
  return (
    <Row title={label} note={note}>
      {options.length === 0 && value === undefined ? (
        <p className="m-0 text-xs leading-[1.55] text-muted">{empty}</p>
      ) : (
        <Select id={id} label={label} value={value ?? ''} options={options} blank={blank} onChange={(v) => onChange(v === '' ? undefined : v)} />
      )}
      {lost && (
        <p role="status" className="m-0 text-[11px] leading-4 text-risk">
          {missing(value)}
        </p>
      )}
      <LinkButton onClick={onSee}>{see}</LinkButton>
    </Row>
  );
}
