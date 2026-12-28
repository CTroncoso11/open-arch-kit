import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { sameJson } from '../../../../src/model/list-pairs.ts';
import { useUi } from '../../store/ui';
import type { PanelLevel, StyleLevel } from '../styles/look';

const common = inspectorTexts().styles;

/** What the definitions of each level are called in a file with pages. */
export const LIST_TITLES: Readonly<Record<StyleLevel, string>> = { file: common.sharedList, page: common.pageList };

interface DefinitionLevelsProps {
  levels: readonly PanelLevel[];
  paged: boolean;
  countIn: (level: PanelLevel) => number;
  /** Said in the place of a list without anything, in a file with pages. */
  empty: Readonly<Record<StyleLevel, string>>;
  children: (level: PanelLevel) => ReactNode;
}

/** The list of a kind of definition, once for the file and once for the page on the canvas. */
export function DefinitionLevels({ levels, paged, countIn, empty, children }: DefinitionLevelsProps) {
  return levels.map((level) => (
    <div key={level.level} className="flex flex-col gap-1.5">
      {paged && <h3 className="m-0 pt-1 text-[10px] font-bold tracking-[.08em] text-muted uppercase">{LIST_TITLES[level.level]}</h3>}
      {countIn(level) > 0 ? children(level) : paged && <p className="m-0 text-xs text-muted">{empty[level.level]}</p>}
    </div>
  ));
}

export interface DefinitionKey {
  name: string;
  level: StyleLevel;
}

interface OpenDefinitionProps<T> {
  editing: DefinitionKey | undefined;
  edit: (key: DefinitionKey) => void;
  levels: readonly PanelLevel[];
  listOf: (level: PanelLevel) => Readonly<Record<string, T>>;
}

interface OpenDefinition<T> {
  name: string;
  level: PanelLevel;
  value: T;
}

/** What `name` is called in a newer list, when it is there with another name. */
function renamedTo<T>(name: string, before: Readonly<Record<string, T>>, now: Readonly<Record<string, T>>): string | undefined {
  const fresh = Object.keys(now).filter((key) => !Object.hasOwn(before, key));
  const gone = Object.keys(before).filter((key) => !Object.hasOwn(now, key));
  return fresh.find((key) => sameJson(now[key], before[name])) ?? (fresh.length === 1 && gone.length === 1 ? fresh[0] : undefined);
}

/** The new name of what is open, when another person gave it one. `at` says which list it is: a name in another list is another thing. */
export function useNewName<T>(at: string | undefined, name: string | undefined, list: Readonly<Record<string, T>> | undefined): string | undefined {
  const seen = useRef<{ at: string; name: string; list: Readonly<Record<string, T>> }>(undefined);
  const was = seen.current;
  const isThere = name !== undefined && list !== undefined && Object.hasOwn(list, name);
  useEffect(() => {
    if (isThere && at !== undefined) seen.current = { at, name, list };
  });
  return name !== undefined && list && !isThere && was?.at === at && was?.name === name ? renamedTo(name, was.list, list) : undefined;
}

/** Says that what is open has another name now. */
export const sayNewName = (name: string): void => useUi.getState().notify(panelTexts().sync.renamed(name));

/**
 * The definition that a panel has on screen: it stays when another person gives it another name. When it goes away, the
 * keyboard goes back to its row, or to the `body` of the panel when the row went too.
 */
export function useOpenDefinition<T>({ editing, edit, levels, listOf }: OpenDefinitionProps<T>): { body: RefObject<HTMLDivElement | null>; open: OpenDefinition<T> | undefined } {
  const body = useRef<HTMLDivElement>(null);
  const left = useRef<DefinitionKey>(undefined);
  const level = editing && levels.find((l) => l.level === editing.level);
  const list = level && listOf(level);
  const renamed = useNewName(level?.place.at, editing?.name, list);
  const name = renamed ?? editing?.name;
  const value = name === undefined || !list || !Object.hasOwn(list, name) ? undefined : list[name];
  const isOpen = value !== undefined;

  useEffect(() => {
    if (!editing || renamed === undefined) return;
    edit({ name: renamed, level: editing.level });
    sayNewName(renamed);
  }, [editing, renamed, edit]);
  useEffect(() => {
    if (isOpen) {
      left.current = editing;
      body.current?.scrollIntoView?.({ block: 'start' });
      return;
    }
    if (!left.current) return;
    const row = `${left.current.level} ${left.current.name}`;
    left.current = undefined;
    (body.current?.querySelector<HTMLElement>(`[data-edit="${row}"]`) ?? body.current)?.focus();
  }, [isOpen, editing]);

  return { body, open: name !== undefined && level && value !== undefined ? { name, level, value } : undefined };
}
