import { CONTROLS, WIRE_KINDS } from '../../../spec/parts/wireframe';
import { HEADING, LANG, LEGEND, type FieldDef } from '../fields';
import type { PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const DEVICES = texts.wireframe.devices;

const KINDS: Readonly<Record<string, string>> = Object.fromEntries(WIRE_KINDS.map((k) => [k, CONTROLS[k].label]));

const CONTROL: readonly FieldDef[] = [
  { k: 'kind', label: texts.wireframe.controlKind, t: 'choice', options: KINDS },
  { k: 'text', label: texts.common.text, t: 'text' },
  { k: 'items', label: texts.wireframe.items, t: 'lines' },
  { k: 'icon', label: texts.field.icon, t: 'icon' },
  { k: 'variant', label: texts.field.variant, t: 'choice', options: texts.wireframe.variants, blank: texts.wireframe.normal, half: true },
  { k: 'width', label: texts.field.width, t: 'size', half: true },
  { k: 'height', label: texts.field.height, t: 'num', min: 1, step: 4, placeholder: 'auto', half: true },
  { k: 'value', label: texts.wireframe.value, t: 'num', min: 0, max: 100, step: 5, half: true },
  { k: 'checked', label: texts.wireframe.checked, t: 'check' },
  { k: 'note', label: texts.field.note, t: 'textarea' },
];

const HINT = texts.wireframe.hint;

export const wireframeViews: PartViews = {
  root: { tag: texts.wireframe.rootTag, fields: [...HEADING, { k: 'device', label: texts.wireframe.device, t: 'choice', options: DEVICES, blank: texts.wireframe.defaultDevice }, LANG, LEGEND], hint: HINT },
  screen: {
    tag: texts.wireframe.screenTag,
    fields: [
      { k: 'title', label: texts.field.title, t: 'text' },
      { k: 'device', label: texts.wireframe.device, t: 'choice', options: DEVICES, blank: texts.wireframe.fromDiagram },
    ],
    hint: HINT,
  },
  control: { tag: texts.wireframe.controlTag, fields: CONTROL, hint: HINT },
};
