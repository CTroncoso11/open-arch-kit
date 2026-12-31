import { useEffect, useRef, useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { RADIUS_MAX } from 'oak-format/engine/model/limits.js';
import { classValue } from '../../../../src/model/look/edit.ts';
import { classNames } from 'oak-format/engine/model/look/resolve.js';
import { lookKeys, takesLook, type DressRole } from 'oak-format/engine/model/look/table.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { runUiAll } from '../../commands/run';
import { useDoc, useFileDoc } from '../../store/doc';
import { Section } from '../inspector/InspectorParts';
import { Button, TOUCH_TARGET } from '../ui/Button';
import { LinkButton } from '../ui/LinkButton';
import { Glyph } from '../ui/Glyph';
import { isNameTaken, panelLevels, useDefinitions } from './look';
import { NameForm } from './NameForm';
import { offeredStyles } from './seen';
import { useStylesPanel } from './store';
import { StyleSample } from './StyleSample';
import { useReturnFocus } from './useReturnFocus';

const texts = inspectorTexts().styles;

const namesOf = (element: JsonObject): string[] => classNames(element).filter((name) => typeof name === 'string');

/** Gives each element the styles that `next` says, all in one undo step. */
function setClasses(ids: readonly string[], objs: readonly JsonObject[], next: (names: readonly string[]) => readonly string[]): void {
  const groups = new Map<string, { ids: string[]; value: Json }>();
  objs.forEach((element, i) => {
    const id = ids[i];
    const value = classValue(next(namesOf(element))) ?? null;
    const key = JSON.stringify(value);
    const group = groups.get(key) ?? { ids: [], value };
    if (id !== undefined) group.ids.push(id);
    groups.set(key, group);
  });
  runUiAll([...groups.values()].map((group) => ({ name: 'style', args: { ids: group.ids, class: group.value } })), { keepSelection: true });
}

/** What the element says itself about its look. */
const ownLook = (element: JsonObject, role: DressRole): [string, Json][] =>
  lookKeys(role).flatMap((key): [string, Json][] => {
    const value = element[key];
    if (value === undefined || !takesLook(role, key, value)) return [];
    /** A free shape rounds its corners more than a style can say. */
    return [[key, key === 'radius' && typeof value === 'number' ? Math.min(RADIUS_MAX, value) : value]];
  });

interface SaveLookProps {
  id: string;
  element: JsonObject;
  role: DressRole;
  onSaved: (name: string) => void;
}

function SaveLook({ id, element, role, onSaved }: SaveLookProps) {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const [naming, setNaming] = useState(false);
  const button = useReturnFocus(naming);
  const look = ownLook(element, role);
  if (naming && file) {
    return (
      <NameForm
        label={texts.name}
        placeholder={texts.namePlaceholder}
        prefix="."
        isTaken={(name) => isNameTaken(panelLevels(file, page), 'styles', `.${name}`)}
        onCancel={() => setNaming(false)}
        onSave={(name) => {
          const { changed } = runUiAll(
            [
              { name: 'style_rule', args: { action: 'set_style', name: `.${name}`, look: Object.fromEntries(look) } },
              { name: 'style', args: { ids: [id], ...Object.fromEntries(look.map(([key]) => [key, null])), class: classValue([...classNames(element), name]) ?? null } },
            ],
            { keepSelection: true },
          );
          if (!changed) return;
          setNaming(false);
          onSaved(name);
        }}
      />
    );
  }
  return (
    <>
      <Button ref={button} className="w-full" title={texts.saveLookHint} disabled={look.length === 0} onClick={() => setNaming(true)}>
        {texts.saveLook}
      </Button>
      {look.length === 0 && <p className="m-0 text-[11px] leading-4 text-muted">{texts.nothingToSave}</p>}
    </>
  );
}

const CHIP = `inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded border py-0.5 pr-2 pl-0.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default ${TOUCH_TARGET}`;

interface ClassFieldProps {
  /** References of the elements that get the style. */
  ids: readonly string[];
  /** The same elements, in the same order. Empty hides the section. */
  objs: readonly JsonObject[];
  /** The part of the table of looks that the element follows; without it the look cannot be saved, as when several are selected. */
  role?: DressRole;
  /** Writes the styles of something that is not an element of the drawing. */
  set?: (names: readonly string[]) => void;
  /** What it can name, where it is not what the diagram on the canvas sees. */
  definitions?: Definitions;
}

/** The styles of what is selected: which ones it has, and the way to make one from its look. */
export function ClassField({ ids, objs, role, set, definitions }: ClassFieldProps) {
  const seen = useDefinitions();
  const { colors, styles } = definitions ?? seen;
  const [id] = ids;
  const [first] = objs;
  const chips = useRef<HTMLDivElement>(null);
  /** The style just made: the keyboard goes to it, because its form is gone. */
  const saved = useRef<string>(undefined);
  useEffect(() => {
    if (saved.current === undefined) return;
    chips.current?.querySelector<HTMLElement>(`[data-style="${saved.current}"]`)?.focus();
    saved.current = undefined;
  });
  if (id === undefined || !first) return null;
  const has = (name: string): number => objs.filter((element) => namesOf(element).includes(name)).length;
  const known = offeredStyles(styles);
  const change = (next: (names: readonly string[]) => readonly string[]): void => (set ? set(next(namesOf(first))) : setClasses(ids, objs, next));
  const missing = [...new Set(objs.flatMap(namesOf))].filter((name) => !Object.hasOwn(styles, `.${name}`));
  return (
    <Section id="classes" title={texts.title}>
      <div className="flex flex-col gap-2">
        {known.length + missing.length === 0 ? (
          <p className="m-0 text-xs leading-[1.55] text-muted">{texts.hint}</p>
        ) : (
          <div ref={chips} role="group" aria-label={texts.classes} className="-m-1 flex max-h-44 flex-wrap gap-1.5 overflow-auto p-1">
            {known.map(([name, rule]) => {
              const count = has(name);
              const all = count === objs.length;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={all ? true : count > 0 ? 'mixed' : false}
                  data-style={name}
                  title={texts.toggle(name, all)}
                  onClick={() => change((names) => (all ? names.filter((other) => other !== name) : [...names, name]))}
                  className={`${CHIP} ${all ? 'border-action bg-action text-on-action' : count > 0 ? 'border-dashed border-action bg-white text-blue' : 'border-line bg-white text-blue hover:border-steel hover:bg-soft'}`}
                >
                  <StyleSample selector={`.${name}`} rule={rule} colors={colors} />
                  <span className="truncate">{name}</span>
                </button>
              );
            })}
            {missing.map((name) => (
              <button
                key={name}
                type="button"
                aria-label={texts.missing(name)}
                title={texts.missing(name)}
                onClick={() => change((names) => names.filter((other) => other !== name))}
                className={`${CHIP} border-risk bg-risk-soft pl-2 text-risk`}
              >
                <span className="truncate line-through">{name}</span> <Glyph name="close" className="size-3.5" />
              </button>
            ))}
          </div>
        )}
        {role !== undefined && ids.length === 1 && (
          <SaveLook
            id={id}
            element={first}
            role={role}
            onSaved={(name) => {
              saved.current = name;
            }}
          />
        )}
        <LinkButton onClick={() => useStylesPanel.getState().setOpen(true)}>{texts.seeAll}</LinkButton>
      </div>
    </Section>
  );
}
