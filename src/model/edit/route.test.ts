import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import { edgeVia, hasManualPath, resetPath, setEndSide, setLabelAt, setVia } from './route.js';

const flow: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b', label: 'x', route: 'curved' }],
};

describe('manual edge path ops', () => {
  it('rounds via points and reads them back', () => {
    const doc = setVia(flow, 0, [{ x: 10.6, y: 3.2 }]);
    expect(edgeAt(doc, 0)?.via).toEqual([{ x: 11, y: 3 }]);
    expect(edgeVia(doc, 0)).toEqual([{ x: 11, y: 3 }]);
    expect(edgeVia(flow, 0)).toEqual([]);
  });

  it('removes via when empty', () => {
    const doc = setVia(setVia(flow, 0, [{ x: 1, y: 2 }]), 0, []);
    expect(edgeAt(doc, 0) && 'via' in (edgeAt(doc, 0) ?? {})).toBe(false);
    expect(hasManualPath(doc, 0)).toBe(false);
  });

  it('does not count an empty via list as a manual path', () => {
    const doc: JsonObject = { ...flow, edges: [{ from: 'a', to: 'b', via: [] }] };
    expect(hasManualPath(doc, 0)).toBe(false);
    expect(hasManualPath(setEndSide(doc, 0, 'from', 'top'), 0)).toBe(true);
    expect(hasManualPath(flow, 5)).toBe(false);
  });

  it('writes exit and enter per end and clears them', () => {
    const doc = setEndSide(setEndSide(flow, 0, 'to', 'left'), 0, 'from', 'top');
    expect(edgeAt(doc, 0)).toMatchObject({ enter: 'left', exit: 'top' });
    expect(edgeAt(setEndSide(doc, 0, 'to', undefined), 0)).not.toHaveProperty('enter');
  });

  it('clamps labelAt to 0..1 with 2 decimals', () => {
    expect(edgeAt(setLabelAt(flow, 0, 1.7), 0)?.labelAt).toBe(1);
    expect(edgeAt(setLabelAt(flow, 0, -3), 0)?.labelAt).toBe(0);
    expect(edgeAt(setLabelAt(flow, 0, 0.12345), 0)?.labelAt).toBe(0.12);
  });

  it('resets only the four manual keys', () => {
    let doc = setVia(flow, 0, [{ x: 1, y: 2 }]);
    doc = setLabelAt(setEndSide(setEndSide(doc, 0, 'from', 'top'), 0, 'to', 'left'), 0, 0.4);
    expect(hasManualPath(doc, 0)).toBe(true);
    const reset = resetPath(doc, 0);
    expect(edgeAt(reset, 0)).toEqual({ from: 'a', to: 'b', label: 'x', route: 'curved' });
    expect(hasManualPath(reset, 0)).toBe(false);
  });
});
