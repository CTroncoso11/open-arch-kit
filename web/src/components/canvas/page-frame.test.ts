// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Box } from 'oak-format/engine/model/model.js';
import { pageBounds, sheetWidth } from 'oak-format/engine/render/page.js';
import { setupDom } from '../../test/setup-dom';
import { stage } from './canvas-fixture';
import { SVGNS } from './dom';
import { chooseNext, closeNextMenu, openNextMenu, useNextMenu } from './next-menu';
import { PageFrameHold, frameOf, setFrame } from './page-frame';
import { setActiveCanvas, type CanvasHandle } from './registry';

setupDom();

const PAGE: Box = { x: 0, y: 0, w: 600, h: 120 };

let svg: SVGSVGElement;
let hold: PageFrameHold;
let applied: Box[];

beforeEach(() => {
  const st = stage();
  svg = st.svg;
  svg.setAttribute('viewBox', `${PAGE.x} ${PAGE.y} ${PAGE.w} ${PAGE.h}`);
  svg.setAttribute('width', String(PAGE.w));
  svg.setAttribute('height', String(PAGE.h));
  const sheet = document.createElement('div');
  sheet.className = 'oak-sheet';
  sheet.style.width = `${sheetWidth(PAGE.w)}px`;
  svg.before(sheet);
  sheet.appendChild(svg);
  applied = [];
  hold = new PageFrameHold(
    () => svg,
    (target, frame) => {
      applied.push(frame);
      setFrame(target, frame);
    },
  );
  const handle: CanvasHandle = {
    svg: () => svg,
    centerPoint: () => ({ x: 250, y: 300 }),
    cancelGesture: () => false,
    reveal: (box) => st.revealed.push(box),
    follow: (ids, then) => {
      st.followed.push(ids);
      then?.(svg);
    },
    holdPage: (ghost, keep) => hold.hold(ghost, keep),
  };
  setActiveCanvas(handle);
});

afterEach(() => {
  closeNextMenu();
  setActiveCanvas(undefined);
  document.body.innerHTML = '';
});

describe('page frame around the next ghost', () => {
  it('grows the page to hold the open menu ghost and restores it when closing without creating', () => {
    expect(openNextMenu('c', 'bottom')).toBe(true);
    const ghost = useNextMenu.getState().menu?.ghost;
    expect(ghost).toBeDefined();
    const grown = pageBounds(PAGE, ghost as Box);
    expect(grown.h).toBeGreaterThan(PAGE.h);
    expect(frameOf(svg)).toEqual(grown);
    expect(svg.parentElement?.style.width).toBe(`${sheetWidth(grown.w)}px`);
    expect(applied).toEqual([grown]);

    expect(closeNextMenu()).toBe(true);
    expect(frameOf(svg)).toEqual(PAGE);
    expect(svg.parentElement?.style.width).toBe(`${sheetWidth(PAGE.w)}px`);
    expect(applied).toHaveLength(2);
  });

  it('keeps the already grown page when the created node renders the same frame', () => {
    expect(openNextMenu('c', 'bottom')).toBe(true);
    const grown = frameOf(svg) as Box;

    expect(chooseNext(undefined, 'Cobrar')).toBe(true);
    expect(frameOf(svg)).toEqual(grown);
    expect(applied).toHaveLength(1);

    const next = freshSvg(grown);
    expect(hold.adopt(next)).toBeUndefined();

    expect(frameOf(next)).toEqual(grown);
    expect(applied).toHaveLength(1);
  });

  it('shows the held frame first and then morphs to a created node frame that does not fit inside it', () => {
    expect(openNextMenu('c', 'bottom')).toBe(true);
    const grown = frameOf(svg) as Box;

    expect(chooseNext(undefined, 'Cobrar')).toBe(true);
    expect(applied).toHaveLength(1);

    const natural: Box = { x: -12, y: 0, w: grown.w + 40, h: grown.h - 4 };
    const next = freshSvg(natural);
    const settle = hold.adopt(next);

    expect(frameOf(next)).toEqual(grown);
    expect(applied).toHaveLength(1);
    expect(settle).toEqual(natural);

    hold.settle(next, settle as Box);
    expect(applied).toEqual([grown, natural]);
    expect(frameOf(next)).toEqual(natural);
  });
});

function freshSvg(frame: Box): SVGSVGElement {
  const next = document.createElementNS(SVGNS, 'svg');
  next.setAttribute('data-oak', 'flow');
  next.setAttribute('viewBox', `${frame.x} ${frame.y} ${frame.w} ${frame.h}`);
  next.setAttribute('width', String(frame.w));
  next.setAttribute('height', String(frame.h));
  const sheet = document.createElement('div');
  sheet.className = 'oak-sheet';
  sheet.style.width = `${sheetWidth(frame.w)}px`;
  sheet.appendChild(next);
  document.body.appendChild(sheet);
  return next;
}
