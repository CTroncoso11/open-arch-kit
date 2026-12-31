// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject, Point } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { nudgeSelection } from './actions';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { stage, type Stage } from './canvas-fixture';
import { finishGesture, moveGesture, paintSelection, planFor, restoreGesture, startGesture, type Gesture } from './gestures';
import { moveDoubleClick } from './move-handle';
import { setActiveCanvas } from './registry';

setupDom();

const DOC: JsonObject = { type: 'sequence', format: 5, participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], steps: [{ from: 'a', to: 'b', label: 'go' }] };
const node = (path: string, x: number, y: number): string => `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="100" data-h="40"><rect/></g>`;
const BODY = node('participants.0', 3, 0) + node('participants.1', 303, 0) + node('steps.0', 53, 80);

let st: Stage;
beforeEach(() => {
  st = stage(DOC, BODY, 'sequence');
});
afterEach(() => {
  setActiveCanvas(undefined);
});

const select = (...ids: string[]): void => {
  useSelection.getState().select({ kind: 'node', ids });
  paintSelection(st.svg, useSelection.getState().selection);
};
const handle = (): Element | null => st.svg.querySelector('.ov-sel .mvh');
const at = (p: Point, altKey = false, target: EventTarget | null = null) => ({ target, clientX: p.x, clientY: p.y, shiftKey: false, altKey });
function grab(): Gesture {
  const plan = planFor(st.svg, at({ x: 0, y: 0 }, false, handle()));
  const gesture = plan && startGesture(st.svg, plan);
  if (!gesture) throw new Error('no gesture');
  return gesture;
}
const steps = (): number => useDoc.getState().past.length;

describe('the handle that takes a piece anywhere', () => {
  it('is on a piece and not on a message', () => {
    select('participants.0');
    expect(handle()).not.toBeNull();
    select('steps.0');
    expect(handle()).toBeNull();
  });

  it('writes the look of all the selected pieces, in one undo step and in steps of the grid', () => {
    select('participants.0', 'participants.1');
    const before = steps();
    const gesture = grab();
    moveGesture(st.svg, gesture, at({ x: 38, y: 150 }));
    finishGesture(st.svg, gesture);
    expect(getAt(docNow(), 'participants')).toMatchObject([{ shiftX: 40, shiftY: 152 }, { shiftX: 40, shiftY: 152 }]);
    expect(steps()).toBe(before + 1);
  });

  it('goes to the pixel with Alt, and changes nothing when it is let go or stays', () => {
    select('participants.0');
    const free = grab();
    moveGesture(st.svg, free, at({ x: 37, y: 5 }, true));
    finishGesture(st.svg, free);
    expect(getAt(docNow(), 'participants.0')).toMatchObject({ shiftX: 37, shiftY: 5 });
    const now = docNow();
    const undone = grab();
    moveGesture(st.svg, undone, at({ x: 90, y: 90 }, true));
    restoreGesture(st.svg, undone);
    finishGesture(st.svg, grab());
    expect(docNow()).toBe(now);
  });

  it('puts the piece back in its place with a double click', () => {
    select('participants.0');
    const gesture = grab();
    moveGesture(st.svg, gesture, at({ x: 37, y: 5 }, true));
    finishGesture(st.svg, gesture);
    paintSelection(st.svg, useSelection.getState().selection);
    expect(moveDoubleClick(st.svg, st.svg.querySelector('.oak-node'))).toBe(false);
    expect(moveDoubleClick(st.svg, handle())).toBe(true);
    expect(getAt(docNow(), 'participants.0')).toEqual({ id: 'a', label: 'A' });
  });

  it('moves with the arrow keys too', () => {
    select('participants.0');
    expect(nudgeSelection({ x: 8, y: 0 })).toBe(true);
    expect(getAt(docNow(), 'participants.0')).toMatchObject({ shiftX: 8 });
    select('steps.0');
    expect(nudgeSelection({ x: 8, y: 0 })).toBe(false);
  });
});
