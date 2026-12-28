// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { overlaps } from 'oak-format/engine/model/edit/placement.js';
import type { Box } from 'oak-format/engine/model/model.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { stage } from '../canvas-fixture';
import { drawStepMarks, markSpot } from './step-marks';

const MARK = { w: 28, h: 18 };

describe('where the numbers of a box go', () => {
  const box: Box = { x: 100, y: 100, w: 57, h: 15 };

  it('over its corner and out of it, also when the box is very small', () => {
    expect(markSpot(box, MARK, [box])).toEqual({ x: 100, y: 80 });
  });

  it('beside that when another box is there', () => {
    const above: Box = { ...box, y: 73 };
    const spot = markSpot(box, MARK, [box, above]);
    expect([box, above].some((other) => overlaps({ ...spot, ...MARK }, other))).toBe(false);
  });

  it('over the corner when there is no free place', () => {
    expect(markSpot(box, MARK, [{ x: 0, y: 0, w: 500, h: 500 }])).toEqual({ x: 100, y: 80 });
  });
});

it('draws the numbers off every box at a third of the size, and only on the boxes of the steps', () => {
  const at = (id: string, x: number, y: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="158" data-h="42"></g>`;
  const doc = { type: 'architecture', nodes: ['a', 'b', 'c'].map((id) => ({ id, title: id })) };
  const st = stage(doc, at('a', 0, 0) + at('b', 214, 0) + at('c', 214, 76), 'architecture');
  const scale = 0.36;
  Object.assign(st.ctm, { a: scale, d: scale });
  drawStepMarks(st.svg, [{ ids: ['a'] }, { ids: ['c'] }, { ids: ['a'] }], pieceIndex(doc));
  const marks = [...st.svg.querySelectorAll('.ov-drop [data-mark]')];
  expect(marks.map((mark) => `${mark.getAttribute('data-mark')}: ${mark.textContent}`)).toEqual(['a: 1, 3', 'c: 2']);
  expect(st.svg.querySelectorAll('.ov-drop .tgt')).toHaveLength(3);
  const numbers = (el: Element | null, name = 'transform'): number[] => (el?.getAttribute(name)?.match(/-?[\d.]+/g) ?? []).map(Number);
  const boxes = [...st.svg.querySelectorAll('.oak-node')].map((el): Box => ({ x: numbers(el, 'data-x')[0] ?? 0, y: numbers(el, 'data-y')[0] ?? 0, w: 158, h: 42 }));
  for (const mark of marks) {
    const [x = 0, y = 0] = numbers(mark);
    const [dx = 0, dy = 0] = numbers(mark.querySelector('.peer-tag'));
    const [width = 0] = numbers(mark.querySelector('rect'), 'width');
    const seen: Box = { x: x + dx / scale, y: y + dy / scale, w: width / scale, h: 18 / scale };
    expect(boxes.filter((box) => overlaps(seen, box))).toEqual([]);
  }
});
