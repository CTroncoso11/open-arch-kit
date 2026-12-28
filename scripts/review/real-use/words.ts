import { animationEn } from 'oak-format/engine/i18n/en/animation.js';
import { bodiesPanelEn } from '../../../src/i18n/en/bodies-panel.js';
import { canvasEn } from '../../../src/i18n/en/canvas.js';
import { casesPanelEn } from '../../../src/i18n/en/cases-panel.js';
import { collabEn } from '../../../src/i18n/en/collab.js';
import { dataEditorEn } from '../../../src/i18n/en/data-editor.js';
import { dataPanelEn } from '../../../src/i18n/en/data-panel.js';
import { inspectorEn } from '../../../src/i18n/en/inspector.js';
import { isleSelectionEn } from '../../../src/i18n/en/isle-selection.js';
import { islesEn } from '../../../src/i18n/en/isles.js';
import { packetsPanelEn } from '../../../src/i18n/en/packets-panel.js';
import { playEn } from 'oak-format/engine/i18n/en/play.js';
import { readyPanelEn } from '../../../src/i18n/en/ready-panel.js';
import { readyEn } from '../../../src/i18n/en/ready.js';
import { sankeyEn } from 'oak-format/engine/i18n/en/sankey.js';
import { shellEn } from '../../../src/i18n/en/shell.js';
import { topicEn } from 'oak-format/engine/i18n/en/topic.js';
import { animationEs } from 'oak-format/engine/i18n/es/animation.js';
import { bodiesPanelEs } from '../../../src/i18n/es/bodies-panel.js';
import { canvasEs } from '../../../src/i18n/es/canvas.js';
import { casesPanelEs } from '../../../src/i18n/es/cases-panel.js';
import { collabEs } from '../../../src/i18n/es/collab.js';
import { dataEditorEs } from '../../../src/i18n/es/data-editor.js';
import { dataPanelEs } from '../../../src/i18n/es/data-panel.js';
import { inspectorEs } from '../../../src/i18n/es/inspector.js';
import { isleSelectionEs } from '../../../src/i18n/es/isle-selection.js';
import { islesEs } from '../../../src/i18n/es/isles.js';
import { packetsPanelEs } from '../../../src/i18n/es/packets-panel.js';
import { playEs } from 'oak-format/engine/i18n/es/play.js';
import { readyPanelEs } from '../../../src/i18n/es/ready-panel.js';
import { readyEs } from '../../../src/i18n/es/ready.js';
import { sankeyEs } from 'oak-format/engine/i18n/es/sankey.js';
import { shellEs } from '../../../src/i18n/es/shell.js';
import { topicEs } from 'oak-format/engine/i18n/es/topic.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';

/* The names that a person reads on the screen, in the two languages at the same time: `uiLang` knows only one. */

const es = {
  animation: animationEs,
  bodies: bodiesPanelEs,
  canvas: canvasEs,
  cases: casesPanelEs,
  collab: collabEs,
  data: dataPanelEs,
  dataEditor: dataEditorEs,
  inspector: inspectorEs,
  isleSelection: isleSelectionEs,
  isles: islesEs,
  packets: packetsPanelEs,
  play: playEs,
  ready: readyEs,
  readyPanel: readyPanelEs,
  sankey: sankeyEs,
  shell: shellEs,
  topic: topicEs,
};

export type Words = typeof es;

const en: Words = {
  animation: animationEn,
  bodies: bodiesPanelEn,
  canvas: canvasEn,
  cases: casesPanelEn,
  collab: collabEn,
  data: dataPanelEn,
  dataEditor: dataEditorEn,
  inspector: inspectorEn,
  isleSelection: isleSelectionEn,
  isles: islesEn,
  packets: packetsPanelEn,
  play: playEn,
  ready: readyEn,
  readyPanel: readyPanelEn,
  sankey: sankeyEn,
  shell: shellEn,
  topic: topicEn,
};

/** Where a text is among the words, the same in every language: `bodies.save`. */
export function wordPath(words: Words, text: string): string {
  const find = (at: unknown, path: readonly string[]): string | undefined => {
    if (at === text) return path.join('.');
    if (typeof at !== 'object' || at === null) return undefined;
    for (const [key, inside] of Object.entries(at)) {
      const found = find(inside, [...path, key]);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return find(words, []) ?? text;
}

export const WORDS: Readonly<Record<Lang, Words>> = { es, en };
