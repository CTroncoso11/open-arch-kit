import { Fragment, type ReactNode, type Ref } from 'react';

/** The parts of a line, which goes on under itself only between two of them. */
export const Parts = ({ of }: { of: readonly string[] }) =>
  of.map((part, i) => (
    <Fragment key={part}>
      {i > 0 && ' '}
      <span className="inline-block max-w-full">{i < of.length - 1 ? `${part} ·` : part}</span>
    </Fragment>
  ));

interface DefinitionRowProps {
  ref?: Ref<HTMLLIElement>;
  /** Marks the button that opens it, so the keyboard can go back there: the level and the name. */
  editKey: string;
  editLabel: string;
  onEdit: () => void;
  /** What moves it to another place of the list, before the sample. */
  handle?: ReactNode;
  dragged?: boolean;
  sample: ReactNode;
  name: string;
  /** What there is to know under the name; given in parts, no part breaks inside. */
  about: string | readonly string[];
  /** Said when something else takes its place. */
  note?: string | undefined;
  /** What can be done with it, at the end of the row. */
  buttons: ReactNode;
  locked: boolean;
  /** What it asks before it goes away. */
  question?: ReactNode;
}

/** One definition of the file in the list of a panel: press it to change it. */
export function DefinitionRow({ ref, editKey, editLabel, onEdit, handle, dragged = false, sample, name, about, note, buttons, locked, question }: DefinitionRowProps) {
  return (
    <li ref={ref} className={`relative flex flex-col gap-1.5 rounded border border-line bg-white px-1.5 py-1.5 ${dragged ? 'opacity-50' : ''}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {handle}
        <button
          type="button"
          data-edit={editKey}
          aria-label={editLabel}
          title={editLabel}
          onClick={onEdit}
          className="flex min-h-7 min-w-0 flex-[1_1_128px] cursor-pointer items-center gap-2 rounded px-1 text-left hover:bg-soft focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11"
        >
          {sample}
          <span className="flex min-w-0 flex-col">
            <span data-name className="truncate text-xs font-bold text-navy">
              {name}
            </span>
            <span data-uses className="text-[11px] leading-4 text-muted">
              {typeof about === 'string' ? about : <Parts of={about} />}
            </span>
          </span>
        </button>
        <fieldset disabled={locked} className="m-0 ml-auto flex min-w-0 gap-1 border-0 p-0">
          {buttons}
        </fieldset>
      </div>
      {note !== undefined && <p className="m-0 px-1 text-[11px] leading-4 text-muted">{note}</p>}
      {question}
    </li>
  );
}
