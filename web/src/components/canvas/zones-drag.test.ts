// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { containerOf, zoneContainer, zoneMembers } from 'oak-format/engine/model/ops.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { hit, stage, type Stage } from './canvas-fixture';
import { finishGesture, moveGesture, planFor, startGesture } from './gestures';
import { groupChoices, groupSelection } from './shape-actions';

setupDom();

const ARCH: JsonObject = {
  type: 'architecture',
  nodes: [{ id: 'web', title: 'Web' }, { id: 'api', title: 'API' }],
  zones: [
    { id: 'cloud', title: 'Cloud', nodes: [{ id: 'job', title: 'Job' }] },
    { id: 'data', title: 'Data', nodes: [{ id: 'db', title: 'DB' }] },
  ],
  edges: [],
};
const box = (cls: string, id: string, [x, y, w, h]: readonly number[]): string =>
  `<g class="${cls}" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/><text>${id}</text></g>`;
const SVG =
  box('oak-zone', 'cloud', [0, 200, 400, 300]) +
  box('oak-zone', 'data', [600, 200, 200, 150]) +
  box('oak-node', 'web', [0, 0, 100, 50]) +
  box('oak-node', 'api', [200, 0, 100, 50]) +
  box('oak-node', 'job', [20, 260, 100, 50]) +
  box('oak-node', 'db', [620, 260, 100, 50]);

let st: Stage;
const at = (target: Element, clientX: number, clientY: number) => ({ target, clientX, clientY, shiftKey: false, altKey: true });
function drag(selector: string, from: readonly [number, number], to: readonly [number, number]): void {
  const plan = planFor(st.svg, at(hit(st.svg, selector), ...from));
  const gesture = plan && startGesture(st.svg, plan);
  if (!gesture) throw new Error('no drag');
  moveGesture(st.svg, gesture, at(st.svg, ...to));
  finishGesture(st.svg, gesture);
}

describe('zones on the canvas', () => {
  beforeEach(() => {
    st = stage(ARCH, SVG, 'architecture');
    useSelection.getState().clear();
  });

  it('go into the zone where they are dropped, with a single step to undo', () => {
    drag('g.oak-zone[data-id="data"] rect', [610, 210], [150, 350]);
    expect(zoneContainer(docNow(), 'data')).toEqual({ kind: 'zone', id: 'cloud' });
    expect(zoneMembers(docNow(), 'cloud')).toEqual({ nodes: ['job', 'db'], zones: ['data'] });
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('stay as they are when they are dropped on themselves', () => {
    drag('g.oak-zone[data-id="data"] rect', [610, 210], [650, 240]);
    expect(zoneContainer(docNow(), 'data')).toEqual({ kind: 'root' });
    expect(docNow().positions).toMatchObject({ db: { x: 660, y: 290 } });
  });

  it('go in with the boxes that are selected with them', () => {
    useSelection.getState().select({ kind: 'mixed', nodes: ['web'], zones: ['data'], shapes: [] });
    drag('g.oak-node[data-id="web"] rect', [10, 10], [150, 350]);
    expect(containerOf(docNow(), 'web')).toEqual({ kind: 'zone', id: 'cloud' });
    expect(zoneContainer(docNow(), 'data')).toEqual({ kind: 'zone', id: 'cloud' });
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('are made with Ctrl+G around the boxes, and taken away without them', () => {
    useSelection.getState().select({ kind: 'node', ids: ['web', 'api'] });
    expect(groupChoices(docNow(), useSelection.getState().selection)).toEqual({ group: true, ungroup: false });
    expect(groupSelection(false)).toBe(true);
    const made = useSelection.getState().selection;
    if (made.kind !== 'zone') throw new Error('no zone');
    expect(zoneMembers(docNow(), made.id)?.nodes).toEqual(['web', 'api']);
    expect(groupChoices(docNow(), made)).toEqual({ group: true, ungroup: true });
    groupSelection(true);
    expect(containerOf(docNow(), 'web')).toEqual({ kind: 'root' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['web', 'api'] });
  });
});
