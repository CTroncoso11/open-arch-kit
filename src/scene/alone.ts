import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { buildScene, applyScene, sceneSourceOf } from 'oak-format/engine/scene/index.js';

/** The drawing with what never stops in it and without its steps: what the editor shows while nobody plays. The same object when nothing moves alone. */
export function movingAlone(spec: DiagramSpec, drawn: RenderedDiagram): RenderedDiagram {
  const source = sceneSourceOf(spec);
  if (!source?.pieces.some(({ motion, carry }) => motion !== undefined || carry !== undefined)) return drawn;
  const svg = applyScene(drawn.svg, buildScene(drawn.svg, { ...source, animate: {} }), { icons: source.definitions.icons });
  return svg === drawn.svg ? drawn : { ...drawn, svg };
}
