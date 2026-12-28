import { HEADING, ICON_COLOR, LANG, LEGEND, STATUS, type FieldDef } from '../fields';
import type { PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const NODE: readonly FieldDef[] = [
  { k: 'label', label: texts.common.text, t: 'text' },
  { k: 'note', label: texts.field.note, t: 'textarea' },
  { k: 'tech', label: texts.field.tech, t: 'tech' },
  { k: 'icon', label: texts.field.icon, t: 'icon' },
  STATUS,
];

const HINT = texts.mindmap.hint;

export const mindmapViews: PartViews = {
  root: {
    tag: texts.mindmap.rootTag,
    fields: [
      ...HEADING,
      { k: 'layout', label: texts.mindmap.layout, t: 'choice', options: texts.mindmap.layouts, implied: 'both' },
      ICON_COLOR,
      LANG,
      LEGEND,
    ],
    hint: HINT,
  },
  center: { tag: texts.mindmap.centerTag, fields: NODE, hint: HINT, duplicable: false },
  node: { tag: texts.mindmap.nodeTag, fields: NODE, hint: HINT },
};
