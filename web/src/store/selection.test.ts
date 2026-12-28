// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { NO_SELECTION, type JsonObject } from 'oak-format/engine/model/model.js';
import { followRenames } from '../sync/follow-renames';
import { useDoc } from './doc';
import { useSelection } from './selection';

const initialSelection = useSelection.getState();
const initialDoc = useDoc.getState();

beforeEach(() => {
  useDoc.setState(initialDoc, true);
  useSelection.setState(initialSelection, true);
});

describe('useSelection', () => {
  it('starts with no selection', () => {
    expect(useSelection.getState().selection).toEqual(NO_SELECTION);
  });

  it('select replaces the selection', () => {
    useSelection.getState().select({ kind: 'zone', id: 'z1' });
    expect(useSelection.getState().selection).toEqual({ kind: 'zone', id: 'z1' });
    useSelection.getState().select({ kind: 'edge', index: 2 });
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 2 });
  });

  it('toggleNode starts a node selection from a non-node selection', () => {
    useSelection.getState().select({ kind: 'lane', id: 'l1' });
    useSelection.getState().toggleNode('a');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a'] });
  });

  it('toggleNode adds and removes ids and empties to no selection', () => {
    const { toggleNode } = useSelection.getState();
    toggleNode('a');
    toggleNode('b');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a', 'b'] });
    toggleNode('a');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['b'] });
    toggleNode('b');
    expect(useSelection.getState().selection).toEqual(NO_SELECTION);
  });

  it('Shift + clic mixes nodes, shapes and zones, and goes back to a plain list when one kind is left', () => {
    const { toggleNode, toggleShapes, toggleZone } = useSelection.getState();
    toggleNode('a');
    toggleShapes(['r', 's']);
    toggleZone('z');
    expect(useSelection.getState().selection).toEqual({ kind: 'mixed', nodes: ['a'], shapes: ['r', 's'], zones: ['z'] });
    toggleZone('z');
    toggleShapes(['r', 's']);
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a'] });
  });

  it('clear resets the selection', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    useSelection.getState().clear();
    expect(useSelection.getState().selection).toEqual(NO_SELECTION);
  });

  it('clears when the open file changes but not when only the text changes', () => {
    useDoc.setState({ file: 'a.json' });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    useDoc.setState({ text: '{"type":"flow"}' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a'] });
    useDoc.setState({ file: 'b.json' });
    expect(useSelection.getState().selection).toEqual(NO_SELECTION);
  });
});

describe('the selected connections when the diagram changes', () => {
  const line = (from: string, to: string): JsonObject => ({ from, to });
  const EDGES = [line('a', 'b'), line('b', 'c'), line('c', 'a')];
  const write = (edges: JsonObject[], more: JsonObject = {}): void => void useDoc.setState({ text: JSON.stringify({ type: 'flow', nodes: ['a', 'b', 'c'].map((id) => ({ id })), edges, ...more }) });
  const selected = () => useSelection.getState().selection;

  beforeEach(() => {
    useDoc.setState({ file: 'a.json' });
    write(EDGES);
  });

  it('Shift + clic adds connections to anything, and takes them out', () => {
    const { select, toggleEdge, toggleNode } = useSelection.getState();
    select({ kind: 'edge', index: 0 });
    toggleEdge(2);
    toggleNode('a');
    expect(selected()).toEqual({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [0, 2] });
    toggleEdge(0);
    toggleEdge(2);
    expect(selected()).toEqual({ kind: 'node', ids: ['a'] });
  });

  it('go with their places when one before them goes away and comes back', () => {
    useSelection.getState().select({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [1, 2] });
    write(EDGES.slice(1));
    expect(selected()).toEqual({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [0, 1] });
    write(EDGES);
    expect(selected()).toEqual({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [1, 2] });
  });

  it('are out when they go away, and never name another one', () => {
    useSelection.getState().select({ kind: 'edge', index: 0 });
    write(EDGES.slice(1));
    expect(selected()).toEqual(NO_SELECTION);
    useSelection.getState().select({ kind: 'several', nodes: [], shapes: [], zones: [], edges: [0, 1] });
    write([line('x', 'y'), line('c', 'a')]);
    expect(selected()).toEqual({ kind: 'edge', index: 1 });
  });

  it('wait for a text that can be read', () => {
    useSelection.getState().select({ kind: 'edge', index: 2 });
    useDoc.setState({ text: '{"type":"flow",' });
    expect(selected()).toEqual({ kind: 'edge', index: 2 });
    write(EDGES.slice(1));
    expect(selected()).toEqual({ kind: 'edge', index: 1 });
  });

  it('follow the new ids that a merge gives to the boxes of this tab', () => {
    useSelection.getState().select({ kind: 'several', nodes: ['b'], shapes: [], zones: [], edges: [0, 1] });
    write([line('z', 'z2'), line('a', 'b2'), line('b2', 'c'), line('c', 'a')]);
    followRenames(new Map([['b', 'b2']]));
    expect(selected()).toEqual({ kind: 'several', nodes: ['b2'], shapes: [], zones: [], edges: [1, 2] });
  });

  it('are none in another page', () => {
    useSelection.getState().select({ kind: 'several', nodes: [], shapes: [], zones: [], edges: [0, 1] });
    useDoc.setState({ page: 'otra' });
    expect(selected()).toEqual(NO_SELECTION);
  });
});
