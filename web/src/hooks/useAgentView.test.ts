// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { setActiveCanvas, type CanvasHandle } from '../components/canvas/registry';
import type { Box } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../store/canvas';
import { useDoc } from '../store/doc';
import { FakeEventSource } from '../test/fake-event-source';
import { setupDom } from '../test/setup-dom';
import { focusView, useAgentView } from './useAgentView';

setupDom();

function canvas() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const reveal = vi.fn((_box: Box) => undefined);
  const fitBox = vi.fn((_box: Box) => undefined);
  const handle: CanvasHandle = { svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal, fitBox };
  return { ...handle, reveal, fitBox };
}

function stream(): FakeEventSource {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  api.events(() => undefined, () => undefined);
  const es = FakeEventSource.last;
  if (!es) throw new Error('sin EventSource');
  return es;
}

describe('useAgentView', () => {
  beforeEach(() => {
    useDoc.setState({ file: 'flujo.oak' });
    useCanvas.setState({ nodeBoxes: { a: { x: 10, y: 20, w: 100, h: 40 }, b: { x: 200, y: 100, w: 50, h: 50 } }, groupBoxes: { z: { x: 0, y: 0, w: 400, h: 300 } }, fitTick: 0 });
  });

  it('lleva a la vista la caja que une los ids pedidos', () => {
    const handle = canvas();
    setActiveCanvas(handle);
    const es = stream();
    renderHook(() => useAgentView());
    es.emit(JSON.stringify({ file: 'flujo.oak', ids: ['a', 'b', 'no-existe'] }), 'view');
    expect(handle.fitBox).toHaveBeenCalledWith({ x: 10, y: 20, w: 240, h: 130 });
    expect(handle.reveal).not.toHaveBeenCalled();
    setActiveCanvas(undefined);
  });

  it('de un elemento girado encuadra lo que ocupa a la vista', () => {
    const handle = canvas();
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    for (const [name, value] of Object.entries({ class: 'oak-node', 'data-id': 'a', 'data-x': 10, 'data-y': 20, 'data-w': 100, 'data-h': 40, 'data-rotate': 90 })) g.setAttribute(name, String(value));
    handle.svg()?.append(g);
    setActiveCanvas(handle);
    focusView(['a']);
    expect(handle.fitBox).toHaveBeenCalledWith({ x: 40, y: -10, w: 40, h: 100 });
    setActiveCanvas(undefined);
  });

  it('sin ids (o sin cajas conocidas) encuadra todo el diagrama', () => {
    const es = stream();
    renderHook(() => useAgentView());
    es.emit(JSON.stringify({ file: 'flujo.oak', ids: [] }), 'view');
    es.emit(JSON.stringify({ file: 'flujo.oak', ids: ['fantasma'] }), 'view');
    expect(useCanvas.getState().fitTick).toBe(2);
  });

  it('ignora otros archivos, eventos inválidos y deja de escuchar al desmontar', () => {
    const es = stream();
    const hook = renderHook(() => useAgentView());
    es.emit(JSON.stringify({ file: 'otro.oak', ids: [] }), 'view');
    es.emit('{roto', 'view');
    hook.unmount();
    es.emit(JSON.stringify({ file: 'flujo.oak', ids: [] }), 'view');
    expect(useCanvas.getState().fitTick).toBe(0);
  });
});
