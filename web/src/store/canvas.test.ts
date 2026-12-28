import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvas } from './canvas';

const initial = useCanvas.getState();

beforeEach(() => {
  useCanvas.setState(initial, true);
});

describe('useCanvas', () => {
  it('starts empty at zoom 1', () => {
    const s = useCanvas.getState();
    expect(s.nodeBoxes).toEqual({});
    expect(s.groupBoxes).toEqual({});
    expect(s.zoom).toBe(1);
    expect(s.fitTick).toBe(0);
    expect(s.zoomBy).toEqual({ factor: 1, tick: 0 });
  });

  it('setBoxes replaces node and group boxes', () => {
    const nodes = { a: { x: 0, y: 0, w: 10, h: 10 } };
    const groups = { z: { x: -5, y: -5, w: 50, h: 50 } };
    useCanvas.getState().setBoxes(nodes, groups);
    expect(useCanvas.getState().nodeBoxes).toEqual(nodes);
    expect(useCanvas.getState().groupBoxes).toEqual(groups);
    useCanvas.getState().setBoxes({}, {});
    expect(useCanvas.getState().nodeBoxes).toEqual({});
  });

  it('setZoom stores the zoom', () => {
    useCanvas.getState().setZoom(2.5);
    expect(useCanvas.getState().zoom).toBe(2.5);
  });

  it('requestFit increments the fit tick', () => {
    useCanvas.getState().requestFit();
    useCanvas.getState().requestFit();
    expect(useCanvas.getState().fitTick).toBe(2);
  });

  it('requestZoom stores the factor and increments the tick', () => {
    useCanvas.getState().requestZoom(1.2);
    expect(useCanvas.getState().zoomBy).toEqual({ factor: 1.2, tick: 1 });
    useCanvas.getState().requestZoom(1.2);
    expect(useCanvas.getState().zoomBy).toEqual({ factor: 1.2, tick: 2 });
    useCanvas.getState().requestZoom(0.8);
    expect(useCanvas.getState().zoomBy).toEqual({ factor: 0.8, tick: 3 });
  });
});
