// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { edgeAt, edgeObjects, findNode } from 'oak-format/engine/model/ops.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { connectNodes, deleteSelection } from './actions';
import { stage, type Stage } from './canvas-fixture';
import { echoDone, echoing } from './echo';
import { finishGesture, moveGesture, startGesture, type Gesture } from './gestures';
import { aimAt } from './join-aim';
import { quickAddFrom } from './node-actions';
import { setActiveCanvas } from './registry';

setupDom();

let st: Stage;
const at = (x: number, y: number) => ({ target: null, clientX: x, clientY: y, shiftKey: false, altKey: false });
const begin = (): Gesture => {
  const g = startGesture(st.svg, { mode: 'connect', from: 'a', p0: { x: 100, y: 25 } });
  if (!g) throw new Error('sin gesto');
  return g;
};
const all = (selector: string): Element[] => [...st.svg.querySelectorAll(selector)];
const edgeOf = (index: number): Element | null => st.svg.querySelector(`g.oak-edge[data-index="${index}"]`);

beforeEach(() => {
  st = stage();
  echoDone();
});
afterEach(() => setActiveCanvas(undefined));

describe('aiming a connection', () => {
  it('shows where it may go: the dots of every other element', () => {
    const g = begin();
    moveGesture(st.svg, g, at(150, 200));
    expect(all('.oak-ov .join-dot')).toHaveLength(8);
    expect(all('.oak-ov .wire')).toHaveLength(1);
  });

  it('lights the target up, marks the dot it enters by and draws the line that will come out', () => {
    const g = begin();
    moveGesture(st.svg, g, at(450, 25));
    expect(all('.oak-ov .aim-box')).toHaveLength(1);
    expect(all('.oak-ov .aim-dot')).toHaveLength(4);
    expect(all('.oak-ov .aim-on')).toHaveLength(1);
    const line = st.svg.querySelector('.oak-ov .aim-line')?.getAttribute('d');
    finishGesture(st.svg, g);
    expect(edgeAt(docNow(), 2)).toMatchObject({ from: 'a', to: 'c' });
    expect(edgeOf(2)?.querySelector('path')?.getAttribute('d')).toBe(line);
    expect(all('.oak-ov .join-dot, .oak-ov .aim-box, .oak-ov .aim-line')).toHaveLength(0);
  });

  it('pointing at a dot fixes that side; elsewhere the router picks it', () => {
    expect(aimAt(st.svg, 'a', { x: 450, y: 2 })).toMatchObject({ id: 'c', side: 'top' });
    expect(aimAt(st.svg, 'a', { x: 450, y: 25 })?.side).toBeUndefined();
    const g = begin();
    moveGesture(st.svg, g, at(450, 2));
    finishGesture(st.svg, g);
    expect(edgeAt(docNow(), 2)).toMatchObject({ from: 'a', to: 'c', enter: 'top' });
  });

  it('catches an element a little before touching it, by its nearest side', () => {
    expect(aimAt(st.svg, 'a', { x: 390, y: 25 })).toMatchObject({ id: 'c', side: 'left' });
    expect(aimAt(st.svg, 'a', { x: 350, y: 200 })).toBeUndefined();
  });

  it('says when the two are joined already', () => {
    const g = begin();
    moveGesture(st.svg, g, at(250, 25));
    expect(st.svg.querySelector('.oak-ov .aim-tag')?.textContent).toBe('Ya están unidos');
    expect(all('.oak-ov .aim-line')).toHaveLength(0);
  });
});

describe('drawn at once', () => {
  it('a connection is in the drawing before the server answers, and goes if it is refused', () => {
    connectNodes('c', 'a');
    expect(edgeOf(2)?.getAttribute('data-from')).toBe('c');
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 2 });
    expect(echoing()).toBe(true);
    connectNodes('c', 'a');
    expect(all('g.oak-edge')).toHaveLength(3);
    expect(edgeObjects(docNow())).toHaveLength(3);
  });

  it('a new element and its connection too', () => {
    quickAddFrom('c', 'right', { item: { type: 'flow', shape: 'decision' }, label: 'Sigue' });
    const node = st.svg.querySelector('g.oak-node[data-id="sigue"]');
    expect(findNode(docNow(), 'sigue')).toBeDefined();
    expect(node?.querySelector('text')?.textContent).toBe('Sigue');
    expect(edgeOf(2)?.getAttribute('data-to')).toBe('sigue');
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('what is deleted leaves at once, with its connections and their labels', () => {
    for (const [i, from, to] of [[0, 'a', 'b'], [1, 'b', 'c']] as const) {
      edgeOf(i)?.setAttribute('data-from', from);
      edgeOf(i)?.setAttribute('data-to', to);
    }
    useSelection.getState().select({ kind: 'node', ids: ['b'] });
    deleteSelection();
    expect(st.svg.querySelector('g.oak-node[data-id="b"]')).toBeNull();
    expect(all('g.oak-edge, g.oak-elabel')).toHaveLength(0);
  });
});
