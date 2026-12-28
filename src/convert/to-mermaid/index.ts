import type { DiagramSpec } from 'oak-format/engine/types.js';
import { Losses } from '../shared.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { archToMermaid } from './arch.js';
import { chartToMermaid } from './chart.js';
import { MermaidLook } from './class-defs.js';
import { classToMermaid } from './class.js';
import { erToMermaid } from './er.js';
import { flowToMermaid } from './flow.js';
import { ganttToMermaid } from './gantt.js';
import { gitgraphToMermaid } from './gitgraph.js';
import { mindmapToMermaid } from './mindmap.js';
import { sequenceToMermaid } from './sequence.js';
import { stateToMermaid } from './state.js';
import { convertTexts } from '../../i18n/convert.js';

function write(spec: DiagramSpec, losses: Losses, look: MermaidLook): string {
  switch (spec.type) {
    case 'flow':
      return flowToMermaid(spec, losses, look);
    case 'architecture':
      return archToMermaid(spec, losses, look);
    case 'gantt':
      return ganttToMermaid(spec, losses);
    case 'sequence':
      return sequenceToMermaid(spec, losses);
    case 'er':
      return erToMermaid(spec, losses, look);
    case 'class':
      return classToMermaid(spec, losses, look);
    case 'state':
      return stateToMermaid(spec, losses, look);
    case 'mindmap':
      return mindmapToMermaid(spec, losses);
    case 'gitgraph':
      return gitgraphToMermaid(spec, losses);
    case 'chart':
      return chartToMermaid(spec, losses);
    case 'wireframe':
      losses.add(convertTexts().toMermaid.wireframe);
      return '';
    case 'sankey':
    case 'topic':
      losses.add(convertTexts().toMermaid[spec.type]);
      return '';
  }
}

const SCENE = ['motions', 'packets', 'icons', 'animate'] as const;

/** What moves, and the drawings of the file: Mermaid has none of it. */
function sceneLoss(spec: DiagramSpec, losses: Losses): void {
  const texts = convertTexts().mermaidStyles;
  const lost = SCENE.filter((key) => Object.keys(spec[key] ?? {}).length > 0).map((key) => texts.sceneParts[key]);
  if (lost.length > 0) losses.add(texts.scene(lost.join(', ')));
}

export interface Exported {
  text: string;
  losses: string[];
}

/**
 * Mermaid text for the types Mermaid can express (flow, sequence, state, er, class, mindmap, gitgraph, gantt, chart).
 * `raw` is the same document as the person wrote it: with it, the look of the boxes goes to the text, as styles when the file has them.
 */
export function exportMermaid(spec: DiagramSpec, raw?: JsonObject): Exported {
  const losses = new Losses();
  const look = new MermaidLook(spec.type, raw);
  const text = write(spec, losses, look);
  look.reportLost(losses);
  sceneLoss(spec, losses);
  return { text: text === '' ? '' : `${text}\n`, losses: losses.list() };
}
