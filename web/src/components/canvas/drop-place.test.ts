// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject, PaletteItem } from 'oak-format/engine/model/model.js';
import { PALETTE_MIME } from 'oak-format/engine/model/model.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { shapeBox, shapesOf } from 'oak-format/engine/model/shapes.js';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { addAtCenter, addFreeEntry, addItemAt } from './actions';
import { setDraggedItem } from './dragged-item';
import { nextSpot, quickAddFrom } from './node-actions';
import { paletteDragOver } from './palette-drop';
import { nodeSize } from '../../../../src/size/index.ts';
import { aligning } from './align-next';
import { stage, type Stage } from './canvas-fixture';

setupDom();

const BOX: PaletteItem = { type: 'shape', id: 'flow-database' };
const ROOT = { kind: 'root' } as const;
const positions = (): JsonObject => (docNow().positions as JsonObject | undefined) ?? {};
const lastId = (): string => Object.keys(positions()).at(-1) ?? '';

describe('a box dropped from the palette', () => {
  let st: Stage;
  beforeEach(() => {
    st = stage();
  });

  it('does not move the view: the person already chose the place', () => {
    addItemAt(BOX, { x: 600, y: 300 }, ROOT);
    expect(Object.keys(positions())).toHaveLength(4);
    expect(st.followed).toEqual([]);
  });

  it('moves the view when a click let the editor choose the place', () => {
    addAtCenter(BOX);
    expect(st.followed).toHaveLength(1);
  });

  it('is drawn at once at its final size, centred on the pointer, and never moved again', () => {
    addItemAt(BOX, { x: 600, y: 300 }, ROOT);
    const id = lastId();
    const size = nodeSize(resolveLook(docNow()), id);
    const { x, y } = positions()[id] as { x: number; y: number };
    const drawn = st.svg.querySelector(`[data-id="${id}"]`);
    expect(['x', 'y', 'w', 'h'].map((k) => Number(drawn?.getAttribute(`data-${k}`)))).toEqual([x, y, size?.w, size?.h]);
    expect(Math.abs(x + (size?.w ?? 0) / 2 - 600)).toBeLessThanOrEqual(4);
    expect(Math.abs(y + (size?.h ?? 0) / 2 - 300)).toBeLessThanOrEqual(4);
    expect(aligning()).toBe(false);
  });
});

describe('where the person drops something, it stays', () => {
  let st: Stage;
  beforeEach(() => {
    st = stage();
  });

  it('a free text is centred on the pointer, not a big box around it', () => {
    addFreeEntry('gen-text', { x: 600, y: 300 });
    const box = shapeBox(shapesOf(docNow()).at(-1) ?? {});
    expect(Math.abs(box.x + box.w / 2 - 600)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.h / 2 - 300)).toBeLessThanOrEqual(1);
  });

  it.each(['left', 'top'] as const)('a "+" dropped on the %s with a long name lands on its ghost', (side) => {
    const at = { x: 600, y: 300 };
    const ghost = nextSpot('b', side, at) ?? { x: 0, y: 0, w: 0, h: 0 };
    expect(quickAddFrom('b', side, { label: 'Validar el pago con tarjeta de credito', at })).toBe(true);
    const id = lastId();
    const size = nodeSize(resolveLook(docNow()), id) ?? { w: 0, h: 0 };
    const { x, y } = positions()[id] as { x: number; y: number };
    expect(size.w).toBeGreaterThan(ghost.w);
    const [now, wanted] = side === 'left' ? [[x + size.w, y + size.h / 2], [ghost.x + ghost.w, ghost.y + ghost.h / 2]] : [[x + size.w / 2, y + size.h], [ghost.x + ghost.w / 2, ghost.y + ghost.h]];
    now.forEach((v, i) => expect(Math.abs(v - (wanted[i] ?? 0))).toBeLessThanOrEqual(1));
  });
  it('the ghost of a drag is as big as what is dragged', () => {
    setDraggedItem({ type: 'flow', shape: 'start' });
    const event = new MouseEvent('dragover', { clientX: 600, clientY: 300 }) as DragEvent;
    Object.defineProperty(event, 'dataTransfer', { value: { types: [PALETTE_MIME], dropEffect: 'none' } });
    expect(paletteDragOver(st.svg, event)).toBe(true);
    const own = nodeSize(resolveLook({ type: 'flow', nodes: [{ id: 'x', kind: 'start' }] }), 'x');
    expect(Number(st.svg.querySelector('.oak-ghost, [data-ghost], .ghost')?.getAttribute('width'))).toBe(own?.w);
  });
});
