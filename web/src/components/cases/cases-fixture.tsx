import { act, render } from '@testing-library/react';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { AnimationPanel } from '../canvas/player/AnimationPanel';
import { useAnimationPanel, type PanelTab } from '../canvas/player/store';
import { stage, type Stage } from '../canvas/canvas-fixture';
import { usePreview } from '../../store/preview';
import { useDoc } from '../../store/doc';

export const ARCH: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { pedido: { label: 'POST /pedidos' }, creado: { label: '201' } },
  nodes: [
    { id: 'web', title: 'Tienda' },
    { id: 'api', title: 'API' },
    { id: 'db', title: 'Base' },
  ],
  edges: [
    { from: 'web', to: 'api', latencyMs: 20 },
    { from: 'api', to: 'db', latencyMs: 100 },
  ],
};
export const STEPS: JsonObject[] = [
  { actions: [{ do: 'send', packet: 'pedido', path: ['web', 'api'] }] },
  { actions: [{ do: 'send', packet: 'creado', path: ['api', 'web'] }] },
];
export const withSteps = (steps: readonly JsonObject[]): JsonObject => ({ ...structuredClone(ARCH), animate: { steps: structuredClone([...steps]) } });

const boxAt = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
/** `ARCH` on the canvas: its three boxes in a row. */
export const ARCH_SVG = `${boxAt('web', 0)}${boxAt('api', 200)}${boxAt('db', 400)}`;

/** The panel on one tab, over the real drawing of the diagram. `body` is what the canvas has. */
export async function openTab(doc: JsonObject, tab: PanelTab, body?: string): Promise<Stage> {
  const { svg } = await renderDiagram(parseDiagram(structuredClone(doc)), { editor: true });
  const st = stage(structuredClone(doc), body);
  usePreview.setState({ html: svg });
  useAnimationPanel.getState().show(tab);
  render(<AnimationPanel />);
  return st;
}
export const undoSteps = (): number => useDoc.getState().past.length;
export const undo = (): void => act(() => useDoc.getState().undo());
