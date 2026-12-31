// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemSize } from '../../../../src/size/index.ts';
import { currentFileDoc, useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { addItemAt } from '../canvas/actions';
import { BoxPartsFields } from './BoxPartsFields';
import { copyElement, docWithSet, elementFromBox, elementItem, ownElements, setElements } from './element-actions';
import { ElementEditor } from './ElementEditor';
import { closeElement, drawElement, useElementEditor } from './store';

// The worker that draws is not in the test page: this drawing has a box with its parts.
vi.mock('../../drawing/index', () => ({
  drawing: {
    sheet: async () => ({
      svg: '<svg><g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="200" data-h="80"><g class="oak-part" data-part="note"/><g class="oak-part oak-port" data-port="out"/></g></svg>',
    }),
  },
}));

setupDom();
beforeEach(() => closeElement());

const CARD = {
  w: 200,
  h: 80,
  parts: { title: { kind: 'text', at: 'top-left', x: 12, y: 12 }, note: { kind: 'text', at: 'bottom-left', x: 12, y: 12, sample: 'v1' }, health: { kind: 'status', at: 'bottom-right', x: 12, y: 12 }, out: { kind: 'port', side: 'right' } },
} as const;
const FILE = { type: 'architecture', format: 6, templates: { card: CARD }, nodes: [{ id: 'pay', title: 'Pay', as: 'card' }, { id: 'web', title: 'Web' }], edges: [] };
const open = (): void => openPartDoc(structuredClone(FILE) as unknown as JsonObject, 'architecture', ['pay']);
const templates = (): Record<string, JsonObject> => (currentFileDoc()?.templates ?? {}) as Record<string, JsonObject>;
const parts = (name = 'card'): Record<string, JsonObject> => templates()[name]?.parts as Record<string, JsonObject>;
const steps = (): number => useDoc.getState().past.length;

describe('the drawing view of an element', () => {
  beforeEach(() => {
    // The test page does not draw: each part says a size.
    Object.assign(SVGElement.prototype, {
      getBBox(this: Element) {
        return this.hasAttribute('data-port') ? { x: 196, y: 36, width: 8, height: 8 } : { x: 20, y: 20, width: 40, height: 12 };
      },
    });
    open();
    act(() => drawElement({ name: 'card', level: 'file' }));
    render(<ElementEditor />);
  });

  afterEach(() => {
    Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
  });

  it('adds a part in one step, and takes it away', async () => {
    const user = userEvent.setup();
    const before = steps();
    await user.click(within(screen.getByRole('group', { name: 'Agregar' })).getByRole('button', { name: 'Ícono' }));
    expect(parts().symbol).toMatchObject({ kind: 'icon' });
    expect(steps()).toBe(before + 1);
    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(parts().symbol).toBeUndefined();
  });

  it('moves a part with the arrow keys, and a port along its side', async () => {
    await waitFor(() => expect(document.querySelector('[data-part-handle="note"]')).not.toBeNull());
    const handle = (name: string): Element => {
      const found = document.querySelector(`[data-part-handle="${name}"]`);
      if (!found) throw new Error(`no ${name}`);
      return found;
    };
    fireEvent.keyDown(handle('note'), { key: 'ArrowRight' });
    expect(parts().note).toMatchObject({ x: 13, y: 12 });
    fireEvent.keyDown(handle('out'), { key: 'ArrowDown' });
    expect(Number(parts().out?.along)).toBeGreaterThan(0.5);
  });

  it('groups parts with Shift and Ctrl+G, and then they move as one', async () => {
    await waitFor(() => expect(document.querySelector('[data-part-handle="note"]')).not.toBeNull());
    const list = within(screen.getByRole('group', { name: 'Qué tiene dentro' }));
    fireEvent.click(list.getByRole('button', { name: 'note' }));
    fireEvent.click(list.getByRole('button', { name: 'health' }), { shiftKey: true });
    fireEvent.click(list.getByRole('button', { name: 'out' }), { shiftKey: true });
    expect(screen.getByText('3 partes elegidas')).toBeTruthy();
    fireEvent.keyDown(list.getByRole('button', { name: 'note' }), { key: 'g', ctrlKey: true });
    expect([parts().note?.group, parts().health?.group, parts().out?.group]).toEqual(['group', 'group', undefined]);
    const note = document.querySelector('[data-part-handle="note"]') as HTMLElement;
    // The test page knows no pointer to hold.
    note.setPointerCapture = () => undefined;
    const before = steps();
    fireEvent.click(list.getByRole('button', { name: 'Todo el elemento' }));
    fireEvent.pointerDown(note, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(note, { clientX: 30, clientY: 0 });
    fireEvent.pointerUp(note, { clientX: 30, clientY: 0 });
    expect(steps()).toBe(before + 1);
    // One sticks to the left and the other to the right: both go to the same side.
    expect(Number(parts().note?.x)).toBeGreaterThan(12);
    expect(Number(parts().note?.x) - 12).toBe(12 - Number(parts().health?.x));
    fireEvent.doubleClick(note);
    await userEvent.click(screen.getByRole('button', { name: 'Desagrupar (Ctrl+Shift+G)' }));
    expect(parts().health?.group).toBeUndefined();
  });
});

describe('the elements of a file', () => {
  it('are those with parts, apart from the ready set', () => {
    open();
    expect(ownElements({ templates: { card: CARD, plain: { fill: '#ffffff' } } } as unknown as Parameters<typeof ownElements>[0]).map(({ ref }) => ref)).toEqual(['card']);
    expect(setElements()).toHaveLength(10);
  });

  it('have their own size before the file has the set', () => {
    const [service] = setElements();
    if (!service) throw new Error('no set');
    const empty: JsonObject = { type: 'architecture', nodes: [], edges: [] };
    for (const doc of [empty, { ...empty, format: 4 }]) {
      openPartDoc(doc, 'architecture');
      expect(itemSize(docWithSet(doc, elementItem(service)), elementItem(service))).toEqual({ w: 210, h: 92 });
    }
  });

  it('take the set and the box in one step, that is undone in one', () => {
    open();
    const before = useDoc.getState().text;
    const steps0 = steps();
    const [service] = setElements();
    if (!service) throw new Error('no set');
    act(() => addItemAt(elementItem(service), { x: 400, y: 300 }, { kind: 'root' }));
    expect(Object.keys((currentFileDoc()?.packages ?? {}) as JsonObject)).toEqual(['oak/architecture']);
    expect(steps()).toBe(steps0 + 1);
    act(() => useDoc.getState().undo());
    expect(useDoc.getState().text).toBe(before);
  });

  it('are made from a box or from the set, and open to draw', () => {
    open();
    const web = findNode(docNow(), 'web');
    if (!web) throw new Error('no web');
    act(() => elementFromBox('web', web));
    expect(Object.keys(parts('web'))).toEqual(expect.arrayContaining(['title', 'in', 'out']));
    expect(findNode(docNow(), 'web')).toMatchObject({ title: 'Web', as: 'web' });
    expect(useElementEditor.getState().open).toEqual({ name: 'web', level: 'file' });
    act(() => copyElement('service'));
    expect(parts('service').owner).toMatchObject({ sample: 'Equipo Cobros' });
  });
});

describe('the texts of a box in its element', () => {
  it('are written in the box, and an empty one goes back', async () => {
    const user = userEvent.setup();
    open();
    const { rerender } = render(<BoxPartsFields id="pay" doc={docNow()} />);
    await user.type(screen.getByLabelText('note'), 'v2{Enter}');
    expect(findNode(docNow(), 'pay')).toMatchObject({ parts: { note: 'v2' } });
    rerender(<BoxPartsFields id="pay" doc={docNow()} />);
    await user.clear(screen.getByLabelText('note'));
    await user.keyboard('{Enter}');
    expect(findNode(docNow(), 'pay')?.parts).toBeUndefined();
  });
});
