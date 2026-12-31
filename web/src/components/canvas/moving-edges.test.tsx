// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeObjects } from 'oak-format/engine/model/ops.js';
import { routeFromContext, type LaidEdge } from 'oak-format/engine/render/route.js';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { attachCollab, detachCollab, useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useGestures } from '../../store/gestures';
import { selectionOfParts, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { followRenames } from '../../sync/follow-renames';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { deleteSelection } from './actions';
import { hit, mountCanvas, stage, type Mounted, type Stage } from './canvas-fixture';
import { ContextMenu } from './ContextMenu';
import { closeContextMenu } from './context-menu';
import { echoDone } from './echo';
import { reconnectPlan } from './edge-handles';
import { paintSelection } from './gestures';
import { finishLabel, openLabelEditor, useLabelEdit, type LabelEdit } from './label-edit';
import { readContext } from './live-route';
import { marqueeDrag } from './marquee';
import { reconnectEnd } from './node-actions';
import { lineMiddle, relayoutOrderBar, useOrderBar } from './order-bar';
import { setActiveCanvas } from './registry';

setupDom();

const PATHS = { ab: 'M100 25L200 25', bc: 'M250 50L250 200', cd: 'M200 225L100 225', da: 'M50 200L50 50' } as const;
type Name = keyof typeof PATHS;
const NAMES: readonly Name[] = ['ab', 'bc', 'cd', 'da'];
const edge = (name: Name, more: JsonObject = {}): JsonObject => ({ from: name.charAt(0), to: name.charAt(1), label: `L${NAMES.indexOf(name)}`, ...more });
const square = (edges: readonly JsonObject[]): JsonObject => ({ type: 'flow', nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })), edges: [...edges] });
const EDGES = NAMES.map((name) => edge(name));

const box = (id: string, x: number, y: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="100" data-h="50"><rect/><text>${id}</text></g>`;
const lineOf = (name: Name, index: number): string =>
  `<g class="oak-edge" data-index="${index}" data-from="${name.charAt(0)}" data-to="${name.charAt(1)}"><path d="${PATHS[name]}"/><path class="oak-hit" d="${PATHS[name]}"/></g>`;
const ROUTES = `<metadata class="oak-route">${JSON.stringify({
  edges: NAMES.map((name, i) => ({ id: `e${i}`, from: name.charAt(0), to: name.charAt(1) })),
  leaves: Object.fromEntries([['a', 0, 0], ['b', 200, 0], ['c', 200, 200], ['d', 0, 200]].map(([id, x, y]) => [id, { x, y, width: 100, height: 50 }])),
  obstacles: [],
  centered: [],
})}</metadata>`;
const bodyOf = (names: readonly Name[]): string => box('a', 0, 0) + box('b', 200, 0) + box('c', 200, 200) + box('d', 0, 200) + names.map(lineOf).join('');

/** Another person changes the connections: the text of the diagram is another one, and the drawing is not here yet. */
const others = (edges: readonly JsonObject[]): string => {
  const text = JSON.stringify(square(edges));
  act(() => useDoc.setState({ text }));
  return text;
};
const without = (...names: readonly Name[]): JsonObject[] => NAMES.filter((name) => !names.includes(name)).map((name) => edge(name));
const chosen = (): string[] => {
  const all = edgeObjects(docNow());
  return selectionParts(useSelection.getState().selection).edges.map((index) => `${String(all[index]?.from)}${String(all[index]?.to)}`);
};
const choose = (...names: readonly Name[]): void => act(() => useSelection.getState().select(selectionOfParts({ edges: names.map((name) => NAMES.indexOf(name)) })));
const written = (): string[] => edgeObjects(docNow()).map(({ from, to, label }) => `${String(from)}${String(to)}:${String(label)}`);
const nextTick = async (): Promise<void> => act(async () => Promise.resolve());

let st: Stage;
beforeEach(() => {
  st = stage(square(EDGES), bodyOf(NAMES) + ROUTES);
  useUi.setState({ toast: undefined });
  echoDone();
});
afterEach(() => {
  act(() => {
    closeContextMenu();
    useLabelEdit.getState().set(undefined);
  });
  setActiveCanvas(undefined);
});

describe('a selection box while another person changes the connections', () => {
  const drag = (add = false) => marqueeDrag(st.svg, { x: 180, y: 40 }, add);

  it('holds the line that is inside it, and what is deleted then is that one', () => {
    const box = drag();
    box.move({ x: 300, y: 210 }, false);
    expect(chosen()).toEqual(['bc']);
    others(without('ab'));
    expect(chosen()).toEqual(['bc']);
    box.move({ x: 301, y: 210 }, false);
    box.finish();
    expect(chosen()).toEqual(['bc']);
    deleteSelection();
    expect(written()).toEqual(['cd:L2', 'da:L3']);
  });

  it('gives back with Escape the ones that were selected before, or lets go of one that is no longer there', () => {
    choose('bc', 'cd');
    const box = drag(true);
    box.move({ x: 190, y: 50 }, false);
    others(without('ab'));
    box.move({ x: 191, y: 50 }, false);
    expect(chosen()).toEqual(['bc', 'cd']);
    others(without('ab', 'cd'));
    box.restore();
    expect(chosen()).toEqual(['bc']);
  });
});

describe('the label of a connection that is being written while another person changes them', () => {
  const open = (name: Name): LabelEdit => {
    act(() => void openLabelEditor(st.svg, { kind: 'edge', index: NAMES.indexOf(name) }));
    const { edit } = useLabelEdit.getState();
    if (!edit) throw new Error('no editor');
    return edit;
  };

  it('goes to its connection, wherever it is now', () => {
    const edit = open('bc');
    others(without('ab'));
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'edge', index: 0 });
    act(() => finishLabel(edit, 'my text'));
    expect(written()).toEqual(['bc:my text', 'cd:L2', 'da:L3']);
  });

  it('is closed when its connection is gone, writes over no other one, and the person reads why with the text', async () => {
    const edit = open('bc');
    act(() => useGestures.getState().setDraft({ box: edit.box, value: 'my text' }));
    others(without('bc'));
    await nextTick();
    expect(useLabelEdit.getState().edit).toBeUndefined();
    expect(useUi.getState().toast).toBe(canvasTexts().textEdit.lost('my text'));
    act(() => finishLabel(edit, 'my text'));
    expect(written()).toEqual(['ab:L0', 'cd:L2', 'da:L3']);
  });

  it('says it too when the person ends at that very moment', () => {
    const edit = open('bc');
    act(() => {
      useDoc.setState({ text: JSON.stringify(square(without('bc'))) });
      finishLabel(edit, 'my text');
    });
    expect(written()).toEqual(['ab:L0', 'cd:L2', 'da:L3']);
    expect(useUi.getState().toast).toBe(canvasTexts().textEdit.lost('my text'));
  });

  it('stays open when the change only gives other names to the boxes of this tab', async () => {
    const edit = open('bc');
    act(() => {
      useDoc.setState({ text: JSON.stringify(square([edge('cd'), { ...edge('ab'), to: 'b2' }, { ...edge('bc'), from: 'b2' }])) });
      followRenames(new Map([['b', 'b2']]));
    });
    await nextTick();
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'edge', index: 2 });
    act(() => finishLabel(edit, 'my text'));
    expect(written()).toEqual(['cd:L2', 'ab2:L0', 'b2c:my text']);
  });
});

describe('the end of a connection that is being moved while another person changes them', () => {
  const grab = (name: Name) => {
    const index = edgeObjects(docNow()).findIndex(({ from, to }) => `${String(from)}${String(to)}` === name);
    paintSelection(st.svg, { kind: 'edge', index });
    const drag = reconnectPlan(st.svg, st.svg.querySelector('.rcn[data-end="to"]'))?.(st.svg);
    if (!drag) throw new Error('no drag');
    return drag;
  };

  it('is that of its connection, or of none', () => {
    const drag = grab('bc');
    others(without('ab'));
    drag.move({ x: 50, y: 225 }, false);
    expect(drag.finish()).toBe(true);
    expect(written()).toEqual(['bd:L1', 'cd:L2', 'da:L3']);
    const lost = grab('cd');
    others([edge('da')]);
    lost.move({ x: 250, y: 25 }, false);
    expect(lost.finish()).toBe(false);
    expect(written()).toEqual(['da:L3']);
  });
});

describe('what others changed, when it is only seen as this person writes', () => {
  afterEach(() => act(() => detachCollab()));

  /** The shared document shows what the others did when the edits of this tab are sent, which an edit does first. */
  const waiting = (edges: readonly JsonObject[]): void => {
    let isShown = false;
    const none = (): void => undefined;
    const flush = (): void => {
      if (isShown) return;
      isShown = true;
      useDoc.setState({ text: JSON.stringify(square(edges)) });
    };
    act(() => {
      attachCollab('demo.json', { access: 'edit', online: () => true, push: none, hold: none, undo: none, redo: none, flush });
      useDoc.setState({ text: JSON.stringify(square(EDGES)), loading: false });
    });
  };

  it('the label, the end and the deletion go to the same connection', () => {
    waiting(without('ab'));
    act(() => void openLabelEditor(st.svg, { kind: 'edge', index: 1 }));
    const { edit } = useLabelEdit.getState();
    act(() => edit && finishLabel(edit, 'my text'));
    expect(written()).toEqual(['bc:my text', 'cd:L2', 'da:L3']);

    waiting(without('ab'));
    act(() => void reconnectEnd(1, 'to', 'd'));
    expect(written()).toEqual(['bd:L1', 'cd:L2', 'da:L3']);
    expect(chosen()).toEqual(['bd']);

    waiting(without('ab'));
    choose('bc');
    act(() => void deleteSelection());
    expect(written()).toEqual(['cd:L2', 'da:L3']);
  });

  it('nothing is written when it is gone', () => {
    waiting(without('bc'));
    act(() => void openLabelEditor(st.svg, { kind: 'edge', index: 1 }));
    const { edit } = useLabelEdit.getState();
    act(() => edit && finishLabel(edit, 'my text'));
    waiting(without('bc'));
    expect(reconnectEnd(1, 'to', 'a')).toBe(false);
    expect(written()).toEqual(['ab:L0', 'cd:L2', 'da:L3']);
  });
});

describe('a drawing that is older than the diagram', () => {
  let mounted: Mounted;
  beforeEach(() => {
    mounted = mountCanvas(st.svg);
  });
  afterEach(() => mounted.canvas.dispose());

  const { svg, draw } = { svg: () => mounted.svg(), draw: (names: readonly Name[], source: string) => act(() => mounted.draw(bodyOf(names), source)) };
  const halos = (): (string | null)[] => [...svg().querySelectorAll('.ov-sel .sel-line')].map((el) => el.getAttribute('d'));
  const pathOf = (name: Name): Element => hit(svg(), `g.oak-edge[data-from="${name.charAt(0)}"][data-to="${name.charAt(1)}"] .oak-hit`);
  const press = (name: Name, more: PointerEventInit = {}): void =>
    act(() => {
      for (const type of ['pointerdown', 'pointerup']) pathOf(name).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', clientX: 500, clientY: 500, ...more }));
    });
  const menuOn = (name: Name): void => act(() => void pathOf(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 500, clientY: 500 })));

  it('the menu adds and takes out the connections it was opened for, wherever they are now', async () => {
    const user = userEvent.setup();
    render(<ContextMenu />);
    press('bc');
    menuOn('cd');
    others(without('ab'));
    expect(chosen()).toEqual(['cd']);
    await user.click(screen.getByRole('menuitem', { name: 'Agregar a la selección' }));
    expect(chosen()).toEqual(['bc', 'cd']);
    menuOn('cd');
    others(EDGES);
    await user.click(screen.getByRole('menuitem', { name: 'Quitar de la selección' }));
    expect(chosen()).toEqual(['bc']);
  });

  it('has the marks and the bar on the lines that are selected, and none on one that is gone', () => {
    press('bc');
    press('cd', { shiftKey: true });
    expect(halos()).toEqual([PATHS.bc, PATHS.cd]);
    others(without('ab'));
    expect(chosen()).toEqual(['bc', 'cd']);
    expect(halos()).toEqual([PATHS.bc, PATHS.cd]);
    for (const path of svg().querySelectorAll('g.oak-edge path')) {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (path.getAttribute('d')?.match(/\d+/g) ?? []).map(Number);
      Object.assign(path, { getTotalLength: () => 1, getPointAtLength: () => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }) });
    }
    act(() => relayoutOrderBar(svg()));
    expect(useOrderBar.getState().rect).toEqual({ left: 150, top: 125, width: 100, height: 100 });
    expect(lineMiddle(svg(), 0)?.at).toEqual({ x: 250, y: 125 });
    others(without('ab', 'bc'));
    expect(chosen()).toEqual(['cd']);
    expect(svg().querySelector('g.oak-sel')?.getAttribute('data-from')).toBe('c');
  });

  it('a press on a line selects that connection; on one that is gone, none', () => {
    others(without('ab'));
    press('da');
    expect(chosen()).toEqual(['da']);
    press('bc', { shiftKey: true });
    expect(chosen()).toEqual(['da', 'bc']);
    press('ab');
    expect(chosen()).toEqual([]);
    menuOn('ab');
    expect(chosen()).toEqual([]);
  });

  it('that arrives late has the places of now', () => {
    const late = others(without('ab'));
    choose('bc');
    others(without('ab', 'bc'));
    draw(['bc', 'cd', 'da'], late);
    press('da');
    expect(chosen()).toEqual(['da']);
    press('cd', { shiftKey: true });
    expect(halos()).toEqual([PATHS.da, PATHS.cd]);
  });

  it('keeps its own places when it is of another text and not of the diagram', () => {
    act(() => {
      usePreview.setState({ isInstead: true });
      mounted.draw(bodyOf(NAMES), undefined);
    });
    others(without('ab'));
    choose('bc');
    expect([...svg().querySelectorAll('g.oak-edge')].map((g) => g.getAttribute('data-index'))).toEqual(['0', '1', '2', '3']);
    act(() => usePreview.setState({ isInstead: false }));
  });

  it('keeps the way that each line was laid', () => {
    const routed = (): Map<number, LaidEdge['points']> => {
      const ctx = readContext(svg());
      if (!ctx) throw new Error('no route');
      return new Map([...routeFromContext(ctx)].flatMap(([id, laid]) => (/^e\d+$/.test(id) ? [[Number(id.slice(1)), laid.points]] : [])));
    };
    const [before, after] = [routed(), (others(without('ab')), routed())];
    expect([after.get(0), after.get(1), after.get(2), after.size]).toEqual([before.get(1), before.get(2), before.get(3), 3]);
  });

  it('loses the lines that are deleted, and no other one', () => {
    choose('bc');
    act(() => void deleteSelection());
    expect([...svg().querySelectorAll('g.oak-edge')].map((g) => `${g.getAttribute('data-from')}${g.getAttribute('data-to')}`)).toEqual(['ab', 'cd', 'da']);
  });

  it('keeps the marks of a connection whose end this person moves', () => {
    choose('bc');
    act(() => void reconnectEnd(1, 'to', 'd'));
    expect(chosen()).toEqual(['bd']);
    expect(svg().querySelector('g.oak-sel')?.getAttribute('data-from')).toBe('b');
  });
});
