import { useMemo } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { slugId } from 'oak-format/engine/model/ids.js';
import { definitionsFor, definitionsIn, inOrder, NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { hasDefinition, levelsOf, usesOf, type DefinitionLevel, type DefinitionUse, type NamedKind } from '../../../../src/model/look/edit.ts';
import { expandFour, expansionOf } from 'oak-format/engine/model/four/expand.js';
import { STATE_TRANSITIONS } from 'oak-format/engine/model/four/types.js';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { lookOrigins, paintOf } from 'oak-format/engine/model/look/resolve.js';
import { dressPieces } from 'oak-format/engine/model/look/pieces.js';
import type { DressRole, LookRole } from 'oak-format/engine/model/look/table.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc, pagesOf, viewOf } from 'oak-format/engine/model/pages.js';
import { joinPath, objectAt } from 'oak-format/engine/model/path.js';
import { LOOK_NAME } from 'oak-format/engine/specs/color.js';
import type { Definitions, StyleRule } from 'oak-format/engine/specs/look.js';
import { currentFileDoc, useDoc, useFileDoc, useParsedDoc } from '../../store/doc';
import { asShapeColor, COLOR_LABEL } from '../ui/ColorSwatches';
import type { Swatch } from '../ui/palette';
import { offeredNames, withPackages } from './seen';

/* What the inspector and the styles panel read from the colours and the styles of the open file. */

const texts = inspectorTexts().styles;
const four = fourPanelTexts().common;

export type StyleLevel = 'file' | 'page';

/** The definitions of the file and of the page on the canvas, with their packages closed. */
export function useWrittenDefinitions(): Definitions {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  return file ? definitionsFor(file, page) : NO_DEFINITIONS;
}

/** All that the diagram on the canvas can name: the definitions of its file, of its page and of its packages. */
export const useDefinitions = (): Definitions => withPackages(useWrittenDefinitions());

/** The same, outside of a component. */
export function definitionsNow(): Definitions {
  const file = currentFileDoc();
  return file ? withPackages(definitionsFor(file, useDoc.getState().page)) : NO_DEFINITIONS;
}

/** What a definition of a level can name: one of all the pages cannot name what only one page has. */
export function useLevelDefinitions({ level, place }: PanelLevel, paged: boolean): Definitions {
  const seen = useDefinitions();
  return paged && level === 'file' ? withPackages(definitionsIn(place.owner)) : seen;
}

export interface InheritedValue {
  /** What gives it: the selector of a style, or the name of a template. */
  selector: string;
  value: Json;
  from: 'style' | 'template' | 'package';
  /** The package of the style, `acme/brand`. */
  package?: string;
}
/** What the styles, a template or a package give to an element, by property, also where the element says something else itself. */
export type Inherited = Readonly<Record<string, InheritedValue>>;

export const NOTHING_INHERITED: Inherited = {};

/** All that an element takes from others: the text of a box too, when a template has it. */
export function inheritedOf(doc: JsonObject, element: JsonObject, role: DressRole, definitions: Definitions): Inherited {
  const bare: JsonObject = { ...(element.as === undefined ? {} : { as: element.as }), ...(element.class === undefined ? {} : { class: element.class }) };
  const out: Record<string, InheritedValue> = {};
  const template = element.as === undefined ? undefined : expansionOf(expandFour(doc, definitions))?.openElement(bare);
  for (const [key, name] of template?.from ?? []) {
    const value = template?.element[key];
    if (value !== undefined) out[key] = { selector: name, value, from: 'template' };
  }
  for (const [key, origin] of Object.entries(lookOrigins(doc, bare, role, definitions))) {
    if (origin.from === 'template') out[key] = { selector: origin.name, value: origin.value, from: 'template' };
    else if (origin.from === 'package') out[key] = { selector: origin.selector, value: origin.value, from: 'package', package: origin.package };
    else if (origin.from === 'style') out[key] = { selector: origin.selector, value: definitions.styles[origin.selector]?.[key] ?? origin.value, from: 'style' };
  }
  return out;
}

export function useInherited(element: JsonObject | undefined, role: DressRole | undefined): Inherited {
  const doc = useParsedDoc();
  const definitions = useWrittenDefinitions();
  return useMemo(() => (!doc || !element || !role || definitions === NO_DEFINITIONS ? NOTHING_INHERITED : inheritedOf(doc, element, role, definitions)), [doc, element, role, definitions]);
}

/** The colours of the file as quick picks after `swatches`. A palette name in use takes the place of the swatch of its colour, and has its own when no one shows it. */
export function withFileColors(swatches: readonly Swatch[], colors: Definitions['colors'], value: string | undefined): readonly Swatch[] {
  const own = offeredNames(colors).map((name) => ({ value: name, hex: colors[name] ?? '', label: name }));
  const named = asShapeColor(value);
  const hex = named === undefined || Object.hasOwn(colors, named) || swatches.some((s) => s.value === named) ? undefined : paintOf('fill', named, colors);
  if (named === undefined || hex === undefined) return [...swatches, ...own];
  const same = swatches.findIndex((s) => s.hex === hex);
  return same < 0 ? [...swatches, { value: named, hex, label: COLOR_LABEL[named] }, ...own] : [...swatches.map((s, i) => (i === same ? { ...s, value: named } : s)), ...own];
}

export interface StyleItem {
  selector: string;
  rule: StyleRule;
}
/** A place of the file with definitions, as the panel shows it. */
export interface PanelLevel {
  level: StyleLevel;
  place: DefinitionLevel;
  styles: readonly StyleItem[];
  colors: Definitions['colors'];
}

/** The level of the file, and in a file with pages also that of the page on the canvas. */
export function panelLevels(file: JsonObject, page: string | undefined): PanelLevel[] {
  const all = levelsOf(file);
  const view = viewOf(file, page);
  const own = isPagesDoc(file) && view?.kind === 'inline' ? all.find(({ page: id }) => id === view.page.id) : undefined;
  return all.filter((place) => place.at === '' || place === own).map((place) => {
    const { colors, styles } = definitionsIn(place.owner);
    return { level: place.at === '' ? 'file' : 'page', place, styles: inOrder(styles).map(([selector, rule]) => ({ selector, rule })), colors };
  });
}

/** Whether a name is in use anywhere that `level` sees. */
export const isNameTaken = (levels: readonly PanelLevel[], kind: NamedKind, name: string): boolean => levels.some(({ place }) => hasDefinition(place.owner, kind, name));

const BASE_ROLES: Readonly<Record<string, readonly LookRole[]>> = { node: ['node'], edge: ['edge', 'relation'], shape: ['shape', 'arrow'], zone: [], page: [] };
/** The same in the types without boxes, and what goes around others. */
const BASE_PIECES: Readonly<Record<string, DressRole>> = { node: 'piece', edge: 'link', zone: 'zone' };

/** How many elements take a style: those that name it, or every one of its kind. */
export function countUses(file: JsonObject, { place }: PanelLevel, selector: string): number {
  const roles = BASE_ROLES[selector];
  if (selector === 'page') return levelsOf(file).filter((level) => isObject(level.owner) && typeof level.owner.type === 'string' && !isPagesDoc(level.owner)).filter((level) => level.at === place.at || place.at === '').length;
  if (!roles) return usesOf(file, place.at, 'styles', selector).length;
  return levelsOf(file)
    .filter((level) => level.at === place.at || (place.at === '' && !hasDefinition(level.owner, 'styles', selector)))
    .reduce((sum, { owner }) => sum + lookElements(owner).filter(({ role }) => roles.includes(role)).length + dressPieces(owner).filter(({ role }) => role === BASE_PIECES[selector]).length, 0);
}

const text = (v: Json | undefined): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);

/** What a piece of a diagram is called, by its id. */
export type PieceNamer = (id: string) => string;
const byId: PieceNamer = (id) => id;

/** The id of what holds the name; the row of a box has that of its box before its own. */
function idOf(diagram: JsonObject, { holder, path }: DefinitionUse): string | undefined {
  const id = text(holder.id);
  const rows = path.indexOf('endpoints');
  const box = id === undefined || rows < 0 ? undefined : text(objectAt(diagram, joinPath(...path.slice(0, rows)))?.id);
  return box === undefined ? id : `${box}.${id}`;
}

function placeOf(diagram: JsonObject, use: DefinitionUse, nameOf: PieceNamer): string {
  const { holder, path } = use;
  const [list, name, part, at] = path;
  const item = (key: string): string => text(objectAt(diagram, joinPath(...path.slice(0, 2)))?.[key]) ?? '';
  switch (list) {
    case 'templates':
      return four.templateUse(String(name));
    case 'effects':
      return four.effectUse(String(name));
    case 'styles':
      return texts.styleUse(styleName(String(name)));
    case 'motions':
      return texts.motionUse(String(name));
    case 'transitions':
      // In a state diagram this is also the list of its connections, which have their own words.
      if (typeof name === 'number') break;
      return four.transitionUse(String(name));
    case STATE_TRANSITIONS:
      return four.transitionUse(String(name));
    case 'packets':
      return texts.packetUse(String(name));
    case 'animate':
      return texts.stepUse(Number(part) + 1);
    case 'scenarios': {
      const title = item('title') || item('id');
      return part === 'steps' ? texts.caseStepUse(title, Number(at) + 1) : texts.caseUse(title);
    }
    case 'taps':
      return texts.tapUse(nameOf(item('on')));
    case 'traces':
      return texts.traceUse(item('title'));
    case 'datasets':
      return texts.tableUse(String(name));
    case 'comments':
      return texts.commentUse;
    case 'heat':
      return texts.heatUse;
  }
  // The query of a chart is in the shape that draws it, or in the diagram when all of it is the chart.
  if (path.at(-2) === 'data' && path.at(-1) === 'from') return texts.chartUse;
  const id = idOf(diagram, use);
  if (id !== undefined) return nameOf(id);
  const [from, to] = [text(holder.from), text(holder.to)];
  if (from !== undefined && to !== undefined) return `${nameOf(from)} → ${nameOf(to)}`;
  return text(holder.label) ?? text(holder.title) ?? text(holder.name) ?? text(holder.text) ?? texts.noNameUse;
}

/** How a person finds each use, without repeating a place. The pieces have their id, or what `namesIn` calls those of a diagram. */
export function placesOf(file: JsonObject, uses: readonly DefinitionUse[], namesIn: (diagram: JsonObject) => PieceNamer = () => byId): string[] {
  const pages = new Map(pagesOf(file).map(({ id, name }) => [id, name]));
  const diagrams = new Map(levelsOf(file).map(({ page, owner }) => [page, { owner, nameOf: namesIn(owner) }]));
  return [
    ...new Set(
      uses.map((use) => {
        const { owner = file, nameOf = byId } = diagrams.get(use.page) ?? {};
        const place = placeOf(owner, use, nameOf);
        return use.page === undefined ? place : `${pages.get(use.page) ?? use.page}: ${place}`;
      }),
    ),
  ];
}

const everything: Readonly<Record<string, string>> = texts.everything;
/** What a style is called on screen: `.name`, or what it applies to. */
export const styleName = (selector: string): string => everything[selector] ?? selector;

/** What the person typed as a name of the file; undefined when nothing of it can be one. */
export function lookNameFrom(typed: string): string | undefined {
  const name = slugId(`x ${typed}`).slice(2);
  return LOOK_NAME.test(name) ? name : undefined;
}
