import { useState, type ReactNode } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { usesOf } from '../../../../src/model/look/edit.ts';
import type { FourKind } from '../../../../src/model/look/four.ts';
import type { UiRun } from '../../commands/run';
import type { definitionPanel } from '../shell/definition-panel';
import { DefinitionLevels, LIST_TITLES, useOpenDefinition, type DefinitionKey } from '../shell/DefinitionLevels';
import { DefinitionRow } from '../shell/DefinitionRow';
import type { OpenFile } from '../shell/DefinitionsPanel';
import { Button } from '../ui/Button';
import { LevelPicker } from './LevelPicker';
import { isNameTaken, panelLevels, placesOf, type PanelLevel, type StyleLevel } from './look';
import { NameForm } from './NameForm';
import { useRemoval } from './useRemoval';
import { useReturnFocus } from './useReturnFocus';

/** Where a command writes: nothing in a file of one diagram. */
export type AtLevel = { level?: StyleLevel };

interface FourBodyTexts {
  hint: string;
  add: string;
  name: string;
  namePlaceholder: string;
  list: string;
  emptyShared: string;
  emptyPage: string;
  replaced: string;
  edit: (name: string) => string;
}

/** One definition on screen, for its editor. */
export interface OpenFour<T> {
  name: string;
  value: T;
  level: PanelLevel;
  paged: boolean;
  at: AtLevel;
  places: readonly string[];
  /** Follows the definition when `run` gives it the name. */
  onRename: (to: string, run: UiRun) => void;
  onBack: () => void;
}

/** What there is to know of a kind to list it and to make a new one. */
interface FourKindProps<T> {
  kind: FourKind;
  texts: FourBodyTexts;
  listOf: (owner: JsonObject) => Readonly<Record<string, T>>;
  /** Writes a new one with that name. */
  make: (name: string, at: AtLevel) => UiRun;
  sampleOf: (name: string, value: T) => ReactNode;
  aboutOf: (value: T, places: number) => string | readonly string[];
}

export interface FourStartProps {
  open: OpenFile;
  edit: (key: DefinitionKey) => void;
  /** The button that had the keyboard is gone. */
  onRemoved: () => void;
}

type AddProps = Pick<FourKindProps<never>, 'kind' | 'texts' | 'make'> & { levels: readonly PanelLevel[]; paged: boolean; onMade: (name: string, level: StyleLevel) => void };

function AddFour({ kind, texts, make, levels, paged, onMade }: AddProps) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<StyleLevel>(paged ? 'page' : 'file');
  const button = useReturnFocus(open);
  if (!open) {
    return (
      <Button ref={button} variant="primary" className="w-full" onClick={() => setOpen(true)}>
        {texts.add}
      </Button>
    );
  }
  return (
    <NameForm
      label={texts.name}
      placeholder={texts.namePlaceholder}
      isTaken={(name) => isNameTaken(levels, kind, name)}
      onSave={(name) => {
        if (!make(name, paged ? { level } : {}).changed) return;
        setOpen(false);
        onMade(name, level);
      }}
      onCancel={() => setOpen(false)}
    >
      {paged && <LevelPicker value={level} onChange={setLevel} />}
    </NameForm>
  );
}

interface FourListProps<T> extends Omit<FourKindProps<T>, 'make'> {
  file: JsonObject;
  level: PanelLevel;
  /** The level of the page on the canvas, when this list is that of all of them. */
  over: PanelLevel | undefined;
  paged: boolean;
  locked: boolean;
  onEdit: (name: string) => void;
  onRemoved: () => void;
}

function FourList<T>({ kind, texts, listOf, sampleOf, aboutOf, file, level, over, paged, locked, onEdit, onRemoved }: FourListProps<T>) {
  const removal = useRemoval({ kind, file, level, paged, onRemoved });
  return (
    <ul aria-label={paged ? LIST_TITLES[level.level] : texts.list} className="m-0 flex list-none flex-col gap-1.5 p-0">
      {Object.entries(listOf(level.place.owner)).map(([name, value]) => (
        <DefinitionRow
          key={name}
          editKey={`${level.level} ${name}`}
          editLabel={texts.edit(name)}
          onEdit={() => onEdit(name)}
          sample={sampleOf(name, value)}
          name={name}
          about={aboutOf(value, placesOf(file, usesOf(file, level.place.at, kind, name)).length)}
          note={over && isNameTaken([over], kind, name) ? texts.replaced : undefined}
          locked={locked}
          buttons={removal.button(name)}
          question={removal.question(name)}
        />
      ))}
    </ul>
  );
}

/** The definitions of one kind of format 4, of the file and of its page, with the way to add one. */
export function FourStart<T>({ open: { file, view, page, locked }, edit, onRemoved, make, ...list }: FourStartProps & FourKindProps<T>) {
  const { kind, texts, listOf } = list;
  const levels = panelLevels(file, page);
  const paged = isPagesDoc(file);
  const own = levels.find(({ level }) => level === 'page');
  return (
    <>
      <p className="m-0 text-xs leading-[1.55] text-muted">{texts.hint}</p>
      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
        <AddFour key={view?.kind === 'inline' ? view.page.id : ''} {...{ kind, texts, make, levels }} paged={own !== undefined} onMade={(name, level) => edit({ name, level })} />
      </fieldset>
      <DefinitionLevels levels={levels} paged={paged} countIn={({ place }) => Object.keys(listOf(place.owner)).length} empty={{ file: texts.emptyShared, page: texts.emptyPage }}>
        {(level) => <FourList {...list} {...{ file, level, paged, locked, onRemoved }} over={level.level === 'file' ? own : undefined} onEdit={(name) => edit({ name, level: level.level })} />}
      </DefinitionLevels>
    </>
  );
}

/** What an editor needs of the definition that is on screen. */
export function openFour<T>(file: JsonObject, kind: FourKind, { name, level, value }: Pick<OpenFour<T>, 'name' | 'level' | 'value'>, edit: (key: DefinitionKey | undefined) => void): OpenFour<T> {
  const paged = isPagesDoc(file);
  return {
    name,
    level,
    value,
    paged,
    at: paged ? { level: level.level } : {},
    places: placesOf(file, usesOf(file, level.place.at, kind, name)),
    onRename: (to, { changed }) => changed && edit({ name: to, level: level.level }),
    onBack: () => edit(undefined),
  };
}

interface FourBodyProps<T> extends FourKindProps<T> {
  open: OpenFile;
  usePanel: ReturnType<typeof definitionPanel>;
  /** The editor of the open one. */
  children: (open: OpenFour<T>) => ReactNode;
}

/** The list of a kind, or the editor of the open one. */
export function FourBody<T>({ open: shown, usePanel, children, ...list }: FourBodyProps<T>) {
  const { file, page, locked } = shown;
  const editing = usePanel((s) => s.editing);
  const { edit } = usePanel.getState();
  const { body, open } = useOpenDefinition({ editing, edit, levels: panelLevels(file, page), listOf: ({ place }) => list.listOf(place.owner) });
  return (
    <div ref={body} tabIndex={-1} className="outline-none">
      {open ? (
        <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
          {children(openFour(file, list.kind, open, edit))}
        </fieldset>
      ) : (
        <div className="flex flex-col gap-3 px-3.5">
          <FourStart {...list} open={shown} edit={edit} onRemoved={() => body.current?.focus()} />
        </div>
      )}
    </div>
  );
}

/** How many there are of a kind in the file and in its page. */
export const countFour = (file: JsonObject, page: string | undefined, listOf: (owner: JsonObject) => object): number => panelLevels(file, page).reduce((sum, { place }) => sum + Object.keys(listOf(place.owner)).length, 0);
