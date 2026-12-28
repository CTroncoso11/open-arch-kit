import { hasDefinition } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { definitionPanel } from '../shell/definition-panel';
import { panelLevels, type StyleLevel } from './look';

export const useConstantsPanel = definitionPanel();
export const useTemplatesPanel = definitionPanel();
export const usePackagesPanel = definitionPanel();

/** Where the file has a template that the page on the canvas sees; undefined for one of a package, which is not changed there. */
export const templateLevel = (file: JsonObject | undefined, page: string | undefined, name: string): StyleLevel | undefined =>
  file && panelLevels(file, page).findLast(({ place }) => hasDefinition(place.owner, 'templates', name))?.level;

/** Opens the panel of the templates with one of them on screen. */
export function openTemplate(name: string): void {
  const level = templateLevel(currentFileDoc(), useDoc.getState().page, name);
  if (level === undefined) return;
  const { setOpen, edit } = useTemplatesPanel.getState();
  setOpen(true);
  edit({ name, level });
}
