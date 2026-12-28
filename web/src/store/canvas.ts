import { create } from 'zustand';
import type { Box } from 'oak-format/engine/model/model.js';

export interface CanvasState {
  /** Layout boxes (SVG user units) read from the rendered sheet after every swap, keyed by node id. */
  nodeBoxes: Record<string, Box>;
  /** Zone (architecture) and lane (flow) boxes, keyed by id. */
  groupBoxes: Record<string, Box>;
  zoom: number;
  setBoxes: (nodeBoxes: Record<string, Box>, groupBoxes: Record<string, Box>) => void;
  setZoom: (zoom: number) => void;
  /** Incremented to ask the canvas to fit the drawing; the canvas owns the actual math. */
  fitTick: number;
  requestFit: () => void;
  /** Incremented to ask the canvas to zoom by a factor around the viewport centre. */
  zoomBy: { factor: number; tick: number };
  requestZoom: (factor: number) => void;
}

export const useCanvas = create<CanvasState>()((set) => ({
  nodeBoxes: {},
  groupBoxes: {},
  zoom: 1,
  setBoxes: (nodeBoxes, groupBoxes) => set({ nodeBoxes, groupBoxes }),
  setZoom: (zoom) => set({ zoom }),
  fitTick: 0,
  requestFit: () => set((s) => ({ fitTick: s.fitTick + 1 })),
  zoomBy: { factor: 1, tick: 0 },
  requestZoom: (factor) => set((s) => ({ zoomBy: { factor, tick: s.zoomBy.tick + 1 } })),
}));
