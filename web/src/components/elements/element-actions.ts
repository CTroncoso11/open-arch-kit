import { withPackage } from 'oak-format/engine/model/four/pack-file.js';
import { freeName } from 'oak-format/engine/model/four/shelves.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isPackageRef } from 'oak-format/engine/model/look/table.js';
import type { Template } from 'oak-format/engine/model/four/types.js';
import type { JsonObject, PaletteItem, VisualKind } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { ARCHITECTURE_PACK, ARCHITECTURE_ELEMENTS, architecturePack, architectureRef, type ArchitectureElement } from '../../../../src/elements/architecture.ts';
import { ELEMENT_SIZE, isElement, partsIn, partsOfBox } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { runUi } from '../../commands/run';
import { currentFileDoc, useDoc } from '../../store/doc';
import { defineTemplate } from '../../store/four-commands';
import { useUi } from '../../store/ui';
import { definitionsNow, isNameTaken, lookNameFrom, panelLevels, type StyleLevel } from '../styles/look';
import { offeredNames, withPackages } from '../styles/seen';
import { templateLevel } from '../styles/four-store';
import { drawElement } from './store';

const texts = elementsTexts();
const SET_START = 'architecture.';

export interface OfferedElement {
  /** How a box asks for it. */
  ref: string;
  title: string;
  template: Template;
  /** Its name when it comes from a package. */
  packed?: string;
}

/** `my-service` as a person reads it. */
export const readable = (name: string): string => {
  const plain = name.slice(name.indexOf('.') + 1).replaceAll('-', ' ');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

/** The elements that the diagram can use now, from what the file writes, without those of the set, which are always offered. */
export function ownElements(written: Definitions): OfferedElement[] {
  const mine = written.templates ?? {};
  const all = withPackages(written).templates ?? {};
  const set = written.packages?.[ARCHITECTURE_PACK]?.templates ?? {};
  return offeredNames(all).flatMap((name) => {
    const template = all[name];
    const isMine = Object.hasOwn(mine, name);
    const isOfSet = !isMine && (isPackageRef(name) ? name.startsWith(SET_START) : Object.hasOwn(set, name) && JSON.stringify(set[name]) === JSON.stringify(template));
    return template && !isOfSet && isElement(template) ? [{ ref: name, title: readable(name), template, ...(isMine ? {} : { packed: name }) }] : [];
  });
}

/** The same template, with its sample texts in the language on screen. */
function told(template: Template): Template {
  const samples: Readonly<Partial<Record<string, string>>> = texts.set.samples;
  const parts = Object.entries(partsIn(template)).map(([name, part]) => [name, part.sample === undefined ? part : { ...part, sample: samples[part.sample] ?? part.sample }]);
  return { ...template, parts: Object.fromEntries(parts) };
}

const setTemplate = (name: ArchitectureElement): Template | undefined => {
  const template = architecturePack().copy.templates?.[name];
  return template && told(template);
};

let ready: OfferedElement[] | undefined;

/** The ready set, with the names of the language on screen. */
export const setElements = (): OfferedElement[] =>
  (ready ??= ARCHITECTURE_ELEMENTS.flatMap((name) => {
    const template = setTemplate(name);
    return template ? [{ ref: architectureRef(name), title: texts.set.names[name], template }] : [];
  }));

export const elementItem = ({ ref, title }: Pick<OfferedElement, 'ref' | 'title'>): PaletteItem => ({ type: 'template', name: ref, title });

/** Whether an item needs the set, which the file does not have yet. */
export const needsSet = (item: PaletteItem | undefined, file: JsonObject | undefined = currentFileDoc()): boolean =>
  item?.type === 'template' && item.name.startsWith(SET_START) && file !== undefined && definitionsIn(file).packages?.[ARCHITECTURE_PACK] === undefined;

/** Puts the set in the file, as part of the change that comes next. True when the file has it. */
export function bringSet(): boolean {
  useDoc.getState().editFile((file) => withPackage(file, architecturePack()), 'push');
  return !needsSet({ type: 'template', name: architectureRef('service'), title: '' });
}

/** The diagram as it will be with this item: the set comes with its first element. For the size of what is not there yet. */
export const docWithSet = (doc: JsonObject, item: PaletteItem | undefined): JsonObject => (needsSet(item) ? withPackage(doc, architecturePack()) : doc);

const paged = (): boolean => {
  const file = currentFileDoc();
  return file !== undefined && isPagesDoc(file);
};
const atFile = (): { level?: StyleLevel } => (paged() ? { level: 'file' } : {});

function freeElementName(start: string): string {
  const file = currentFileDoc();
  const levels = file ? panelLevels(file, useDoc.getState().page) : [];
  const isTaken = (name: string): boolean => isNameTaken(levels, 'templates', name);
  return isTaken(start) ? freeName(`${start}-`, isTaken) : start;
}

/** What a new element has: the name of the box and a port on each side. */
export const blankElement = (): Template => ({ w: ELEMENT_SIZE.w, h: ELEMENT_SIZE.h, radius: 12, parts: partsOfBox({}) }) as Template;

/** A copy of an element of a package in the file, where it can be changed. */
export function copyElement(name: ArchitectureElement): void {
  const template = setTemplate(name);
  if (!template) return;
  const own = freeElementName(name);
  if (!defineTemplate({ action: 'set', name: own, template, ...atFile() }).changed) return;
  useUi.getState().notify(texts.set.copied(own), 'good');
  drawElement({ name: own, level: 'file' });
}

const labelOf = (box: JsonObject): string => [box.title, box.label, box.id].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? '';

/** Makes an element from a box, which then uses it, and opens it to draw. */
export function elementFromBox(id: string, box: JsonObject): void {
  const name = freeElementName(lookNameFrom(labelOf(box)) ?? 'element');
  const { changed } = runUi('template_define', { action: 'from_box', id, name, element: true, ...atFile() }, { keepSelection: true });
  if (!changed) return;
  useUi.getState().notify(texts.box.made(name), 'good');
  drawElement({ name, level: 'file' });
}

/** The element of a box, when it is of the file and can be drawn. */
export function ownElementOf(box: JsonObject): { name: string; level: StyleLevel } | undefined {
  const file = currentFileDoc();
  const name = typeof box.as === 'string' ? box.as : undefined;
  if (!file || name === undefined) return undefined;
  const level = templateLevel(file, useDoc.getState().page, name);
  return level && isElement(definitionsNow().templates?.[name]) ? { name, level } : undefined;
}

const ELEMENT_KINDS = ['architecture', 'flow', 'state', 'class'] as const;

/** The type of diagram that draws a sample: the one on the canvas when its boxes can be elements. */
export const elementKind = (doc: JsonObject | undefined): VisualKind => ELEMENT_KINDS.find((kind) => kind === doc?.type) ?? 'flow';

export const takesElements = (doc: JsonObject | undefined): boolean => ELEMENT_KINDS.some((kind) => kind === doc?.type);
