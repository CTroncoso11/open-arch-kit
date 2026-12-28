import type { Imported } from '../index.js';
import { raiseFormat } from 'oak-format/engine/model/look/format.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { assertFits } from '../growth.js';
import { Losses } from '../shared.js';
import { importArchitecture } from './architecture.js';
import { importPie, importXyChart } from './chart.js';
import { importClass } from './class.js';
import { importEr } from './er.js';
import { importFlowchart } from './flowchart.js';
import { importGantt } from './gantt.js';
import { importGitGraph } from './gitgraph.js';
import { importMindmap } from './mindmap.js';
import { importSequence } from './sequence.js';
import { importState } from './state.js';
import { type MermaidSource, readSource } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type Importer = (src: MermaidSource, losses: Losses) => unknown;

const IMPORTERS: [header: RegExp, importer: Importer][] = [
  [/^(flowchart|graph)$/i, importFlowchart],
  [/^sequenceDiagram$/i, importSequence],
  [/^stateDiagram(-v2)?$/i, importState],
  [/^erDiagram$/i, importEr],
  [/^classDiagram(-v2)?$/i, importClass],
  [/^mindmap$/i, importMindmap],
  [/^gitGraph:?$/i, importGitGraph],
  [/^gantt$/i, importGantt],
  [/^pie$/i, importPie],
  [/^xychart(-beta)?$/i, importXyChart],
  [/^architecture(-beta)?$/i, importArchitecture],
];

export const MERMAID_HEADER = /^(flowchart|graph|sequenceDiagram|stateDiagram(-v2)?|erDiagram|classDiagram(-v2)?|mindmap|gitGraph|gantt|pie|xychart(-beta)?|architecture(-beta)?|journey|timeline|quadrantChart|requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|sankey(-beta)?|block(-beta)?|packet(-beta)?|kanban|radar(-beta)?|treemap(-beta)?|zenuml)\b/;

export function importMermaid(text: string): Imported {
  const losses = new Losses();
  const src = readSource(text, losses);
  const importer = IMPORTERS.find(([re]) => re.test(src.header))?.[1];
  if (!importer) {
    throw new Error(
      src.header
        ? convertTexts().mermaid.unsupportedType(src.header)
        : convertTexts().mermaid.noHeader,
    );
  }
  const data = importer(src, losses);
  assertFits(data, text);
  return { data: isObject(data) ? raiseFormat(data) : data, losses: losses.list() };
}
