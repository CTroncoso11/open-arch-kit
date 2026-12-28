// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject, Selection } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { pressPiece, stage, type Stage } from '../canvas/canvas-fixture';
import { PickBar } from '../canvas/player/PickBar';
import { useTimeline } from '../canvas/player/timeline-store';
import { DOUBLE_TAP_MS } from '../canvas/touch';
import { docNow } from '../inspector/parts/test-utils';
import { CANVAS_PRESS } from '../ui/usePopover';
import { drawTags } from './data-tags';
import { useDataPanel } from '../data/store';
import { ARCH_SVG, openTab, STEPS, undo, undoSteps, withSteps } from './cases-fixture';

setupDom();

const value = (data: string, to: number | string, more: JsonObject = {}): JsonObject => ({ do: 'value', data, to, ...more });
const [ASK = {}, ANSWER = {}] = STEPS.flatMap(({ actions }) => actions as JsonObject[]);
const SAVE: JsonObject = { do: 'send', packet: 'pedido', path: ['api', 'db'] };
const PLAIN: JsonObject[] = [{ actions: [ASK] }, { actions: [SAVE] }, { actions: [ANSWER] }];
const caseOf = (more: JsonObject): JsonObject => ({ ...withSteps(STEPS), scenarios: [{ id: 'buena', title: 'Compra buena', steps: PLAIN, ...more }] });
const STOCK = caseOf({ data: { stock: 3, total: 90 }, seen: { stock: { on: 'db' } }, steps: [{ actions: [ASK] }, { actions: [{ ...SAVE, then: [value('stock', 2)] }] }, { actions: [ANSWER] }] });

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const data = (): ReturnType<typeof within> => within(screen.getByRole('group', { name: 'Con qué datos empieza' }));
const row = (name: string): HTMLElement => data().getByRole('button', { name: new RegExp(`^${name}`) });
const now = (): JsonObject => (docNow().scenarios as JsonObject[])[0] ?? {};
const steps = (): unknown => now().steps;

async function open(doc: JsonObject, name?: string): Promise<{ user: UserEvent; st: Stage }> {
  const user = userEvent.setup();
  const st = await openTab(doc, 'cases', ARCH_SVG);
  await user.click(button('Editar Compra buena'));
  await user.click(button(/^Datos/));
  if (name !== undefined) await user.click(row(name));
  return { user, st };
}
async function write(user: UserEvent, label: string, text: string, where: Pick<typeof screen, 'getByLabelText'> = data()): Promise<void> {
  const field = where.getByLabelText(label);
  await user.clear(field);
  await user.type(field, `${text}{Enter}`);
}
const node = (id: string): Selection => ({ kind: 'node', ids: [id] });
const select = (id: string): void => act(() => useSelection.getState().select(node(id)));
/** Until a press cannot be the first one of a double one any more. */
const wait = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, DOUBLE_TAP_MS + 30)));
async function press(selection: Selection): Promise<void> {
  act(() => pressPiece(selection));
  await wait();
}

describe('the data of a case', () => {
  it('say what they are while there is none, and the first one asks for its name', async () => {
    const { user } = await open(caseOf({}));
    expect(data().getByText(/^Un valor es un número o un texto del caso, como “stock 3”/)).toBeTruthy();
    await user.click(button('Agregar un valor'));
    expect(document.activeElement).toBe(data().getByLabelText('Nombre'));
    await user.keyboard('stock{Enter}');
    await write(user, 'Empieza en', '3');
    expect(now()).toMatchObject({ data: { stock: 3 }, steps: PLAIN });
    expect(undoSteps()).toBe(3);
  });

  it('are rows with the place and the change of each one, and one is open at a time', async () => {
    const { user } = await open(STOCK);
    expect(row('stock').textContent).toBe('stockEn Base, cambia en el paso 232');
    expect(row('total').textContent).toBe('totalSin lugar90');
    await user.click(row('stock'));
    await user.click(row('total'));
    expect([row('stock'), row('total')].map((el) => el.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    await user.keyboard('{Escape}');
    expect(row('total').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(row('total'));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('list', { name: 'Pasos' })).toBeTruthy();
  });

  it('go to a box, to the packet or nowhere, each time in one undo step', async () => {
    const { user } = await open(STOCK, 'total');
    const place = data().getByLabelText('Se ve en');
    await user.selectOptions(place, 'API');
    expect(now().seen).toEqual({ stock: { on: 'db' }, total: { on: 'api' } });
    await user.selectOptions(place, 'El paquete');
    expect(now().seen).toEqual({ stock: { on: 'db' }, total: { travels: true } });
    expect(row('total').textContent).toContain('Viaja en el paquete');
    await user.selectOptions(place, 'Sin lugar');
    expect(now().seen).toEqual({ stock: { on: 'db' } });
    expect(undoSteps()).toBe(3);
  });

  it('go to the box that is pressed on the drawing, which does not stay selected', async () => {
    const { st } = await open(STOCK, 'total');
    expect(st.svg.querySelectorAll('.ov-drop .tgt')).toHaveLength(3);
    await press(node('web'));
    expect(now().seen).toEqual({ stock: { on: 'db' }, total: { on: 'web' } });
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
    expect(useUi.getState().toast).toBe('total se ve en Tienda.');
    await press({ kind: 'edge', index: 0 });
    expect(useUi.getState().toast).toBe('Toca una caja.');
    expect(undoSteps()).toBe(1);
    await userEvent.click(row('total'));
    await press(node('api'));
    expect(now().seen).toMatchObject({ total: { on: 'web' } });
    expect(useSelection.getState().selection).toEqual(node('api'));
  });

  it('stay where they are when a drag, a right click or a double click takes a box', async () => {
    await open(STOCK, 'total');
    const { seen } = now();
    // A drag and a right click select the box, and the canvas says no press.
    select('api');
    await wait();
    expect(useSelection.getState().selection).toEqual(node('api'));
    act(() => pressPiece(node('web')));
    await press(node('web'));
    expect(now().seen).toEqual(seen);
    expect(useUi.getState().toast).toBeUndefined();
    expect(undoSteps()).toBe(0);
  });

  it('do not move while the boxes are asked for the steps: each press is a step', async () => {
    await open(STOCK, 'total');
    render(<PickBar />);
    act(() => useTimeline.getState().ask({ want: 'steps' }));
    const { seen } = now();
    select('api');
    expect(now().seen).toEqual(seen);
    expect(steps()).toHaveLength(4);
    expect(undoSteps()).toBe(1);
    act(() => useTimeline.getState().ask(undefined));
    await press(node('api'));
    expect(now().seen).toMatchObject({ total: { on: 'api' } });
  });

  it('have no marks and take no press while the steps play, nor the press that stops them', async () => {
    const { st } = await open(STOCK, 'total');
    const marks = (): number => st.svg.querySelectorAll('.ov-drop > *').length;
    expect(marks()).toBe(3);
    act(() => useTimeline.getState().play(0));
    expect(marks()).toBe(0);
    // The canvas says that it is pressed, what plays stops, and then the box is chosen with no press said.
    act(() => {
      window.dispatchEvent(new Event(CANVAS_PRESS));
      useTimeline.getState().leave();
    });
    select('web');
    await wait();
    expect(now().seen).toEqual({ stock: { on: 'db' } });
    expect(marks()).toBe(3);
    await press(node('web'));
    expect(now().seen).toMatchObject({ total: { on: 'web' } });
  });

  it('Escape leaves the field, then the row, then the data, then the case', async () => {
    await open(STOCK, 'stock');
    const escape = (): boolean => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    act(() => data().getByLabelText('Nombre').focus());
    expect(escape()).toBe(false);
    expect(document.activeElement).toBe(row('stock'));
    expect(row('stock').getAttribute('aria-expanded')).toBe('true');
    expect(escape()).toBe(false);
    expect(row('stock').getAttribute('aria-expanded')).toBe('false');
    expect(escape()).toBe(false);
    expect(document.activeElement).toBe(button(/^Datos/));
    expect(escape()).toBe(false);
    expect(document.activeElement).toBe(button('Editar Compra buena'));
    expect(escape()).toBe(true);
  });

  it('change in a step when the packet arrives, in another one or never; each time in one undo step', async () => {
    const { user } = await open(caseOf({ data: { stock: 3 }, seen: { stock: { on: 'db' } } }), 'stock');
    const when = data().getByLabelText('Cambia');
    expect(data().queryByLabelText('Pasa a')).toBeNull();
    await user.selectOptions(when, 'Paso 2');
    expect(steps()).toEqual([PLAIN[0], { actions: [{ ...SAVE, then: [value('stock', 2)] }] }, PLAIN[2]]);
    await write(user, 'Pasa a', 'agotado');
    expect(steps()).toEqual([PLAIN[0], { actions: [{ ...SAVE, then: [value('stock', 'agotado')] }] }, PLAIN[2]]);
    await user.selectOptions(data().getByLabelText('Cambia'), 'Paso 3');
    expect(steps()).toEqual([PLAIN[0], PLAIN[1], { actions: [{ ...ANSWER, then: [value('stock', 'agotado')] }] }]);
    expect(undoSteps()).toBe(3);
    await user.selectOptions(data().getByLabelText('Cambia'), 'Nunca');
    expect(steps()).toEqual(PLAIN);
    expect(undoSteps()).toBe(4);
    undo();
    expect(row('stock').textContent).toContain('cambia en el paso 3');
  });

  it('change on their way when they travel', async () => {
    const { user } = await open(caseOf({ data: { total: 9 }, seen: { total: { travels: true } }, steps: [{ actions: [{ ...SAVE, path: ['web', 'api'], overMs: 1000, delayMs: 200 }] }] }), 'total');
    await user.selectOptions(data().getByLabelText('Cambia'), 'Paso 1');
    expect(steps()).toMatchObject([{ actions: [{ do: 'send' }, value('total', 8, { delayMs: 700 })] }]);
  });

  it('keep their row open under another name, also after undo, and go with all that is theirs', async () => {
    const { user } = await open(STOCK, 'stock');
    await write(user, 'Nombre', 'unidades');
    expect(now()).toMatchObject({ data: { unidades: 3, total: 90 }, seen: { unidades: { on: 'db' } } });
    expect(JSON.stringify(steps())).toContain('"data":"unidades"');
    expect(row('unidades').getAttribute('aria-expanded')).toBe('true');
    undo();
    expect(row('stock').getAttribute('aria-expanded')).toBe('true');
    await user.click(button('Quitar stock'));
    await user.click(button('Eliminar y quitarlo de ahí'));
    expect(now()).toEqual({ id: 'buena', title: 'Compra buena', data: { total: 90 }, steps: PLAIN });
    expect(document.activeElement).toBe(button('Agregar un valor'));
    expect(undoSteps()).toBe(1);
  });

  it('have over them the packets that the steps send, which open with the rest of the data', async () => {
    const { user } = await open(STOCK, 'stock');
    const packets = within(screen.getByRole('list', { name: 'Paquetes que envían los pasos' })).getAllByRole('button');
    expect(packets.map((el) => /^(pedido|creado)/.exec(el.textContent ?? '')?.[0])).toEqual(['pedido', 'creado']);
    expect(screen.queryByRole('button', { name: 'Abrir el caso' })).toBeNull();
    await user.click(packets[1] ?? document.body);
    expect(useDataPanel.getState()).toMatchObject({ open: true, editing: { kind: 'packet', name: 'creado', level: 'file' } });
    expect(undoSteps()).toBe(0);
  });

  it('say that the drawing hides one with a secret name', async () => {
    await open(caseOf({ data: { token: 'abc' } }), 'token');
    expect(data().getByText(/•••/)).toBeTruthy();
  });
});

describe('the action that changes a datum', () => {
  it('is offered in the steps of a case that has data, and has its own fields', async () => {
    const { user } = await open(STOCK);
    await user.click(button(/^Datos/));
    act(() => useTimeline.getState().openStep(2));
    await user.click(within(screen.getByRole('group', { name: 'Agregar una acción al paso 3' })).getByRole('button', { name: 'Agregar: Dato' }));
    const last = (): unknown => ((steps() as JsonObject[])[2]?.actions as JsonObject[])[1];
    // It is 2 since the step before.
    expect(last()).toEqual(value('stock', 1));
    await user.selectOptions(screen.getByLabelText('Dato'), 'total');
    await write(user, 'Pasa a', '80', screen);
    expect(last()).toEqual(value('total', 80));
    expect(undoSteps()).toBe(3);
  });

  it('is not offered without data', async () => {
    const { user } = await open(caseOf({}));
    await user.click(button(/^Datos/));
    act(() => useTimeline.getState().openStep(0));
    expect(screen.queryByRole('button', { name: 'Agregar: Dato' })).toBeNull();
  });
});

describe('the tags of the data on the canvas', () => {
  const tags = (st: Stage): (string | null)[] => [...st.svg.querySelectorAll('.ov-data [data-tag]')].map((tag) => `${tag.getAttribute('data-tag')}: ${tag.textContent}`);

  /** The box of the only tag in the drawing. */
  function seenTag(st: Stage): Record<'x' | 'y' | 'width' | 'height', number> {
    const rect = st.svg.querySelector('.ov-data [data-tag] rect');
    const at = (name: string): number => Number(rect?.getAttribute(name));
    const seen = { x: at('x'), y: at('y'), width: at('width'), height: at('height') };
    for (let el = rect?.parentElement; el && !el.matches('.ov-data'); el = el.parentElement) {
      for (const [, name, first = '0', second = first] of [...(el.getAttribute('transform') ?? '').matchAll(/(\w+)\((\S+?)(?: (\S+))?\)/g)].reverse()) {
        const [a, b] = [Number(first), Number(second)];
        if (name === 'translate') Object.assign(seen, { x: seen.x + a, y: seen.y + b });
        else Object.assign(seen, { x: seen.x * a, y: seen.y * a, width: seen.width * a, height: seen.height * a });
      }
    }
    return seen;
  }

  it('say what each one starts at, and what it is after the step that is open', async () => {
    const { user, st } = await open(STOCK);
    expect(tags(st)).toEqual(['db: stock 3']);
    await user.click(button(/^Datos/));
    act(() => useTimeline.getState().openStep(0));
    expect(tags(st)).toEqual(['db: stock 3']);
    act(() => useTimeline.getState().openStep(1));
    expect(tags(st)).toEqual(['db: stock 2']);
    act(() => useTimeline.getState().openStep(2));
    expect(tags(st)).toEqual(['db: stock 2']);
    await user.click(button('Volver a los casos'));
    expect(tags(st)).toEqual([]);
    expect(useDoc.getState().past).toEqual([]);
  });

  it('are there while the case has no steps, over the lower edge of the box where it is now', async () => {
    const { st } = await open(caseOf({ data: { stock: 3 }, seen: { stock: { on: 'api' } }, steps: [] }));
    expect(tags(st)).toEqual(['api: stock 3']);
    const { x, y, width, height } = seenTag(st);
    expect(x + width / 2).toBeCloseTo(250, 0);
    expect(y + height / 2).toBeCloseTo(50, 0);
  });

  it('can be read when the drawing is small, and grow down from where they were', async () => {
    const { st } = await open(caseOf({ data: { stock: 3 }, seen: { stock: { on: 'api' } }, steps: [] }));
    const full = seenTag(st);
    Object.assign(st.ctm, { a: 0.36, d: 0.36 });
    act(() => useCanvas.getState().setZoom(0.36));
    const small = seenTag(st);
    expect(small.height * 0.36).toBeCloseTo(full.height, 0);
    expect(small.y).toBeCloseTo(full.y, 5);
    expect(small.x + small.width / 2).toBeCloseTo(full.x + full.width / 2, 5);
  });

  it('can be read in the drawing that plays too, with those of the packets', () => {
    const st = stage();
    Object.assign(st.ctm, { a: 0.5, d: 0.5 });
    const host = document.createElement('div');
    host.className = 'oak-scene';
    st.svg.after(host);
    const played = host.attachShadow({ mode: 'open' });
    played.innerHTML = '<svg><g class="oak-tags"><g class="oak-tag"><rect x="10" y="40" width="60" height="18"/></g></g><g class="oak-trip-tag"><g class="oak-tag"><rect x="-20" y="-30" width="40" height="18"/></g></g></svg>';
    drawTags(st.svg, []);
    expect(played.querySelector('.oak-tags')?.getAttribute('transform')).toBe('translate(40 40) scale(2) translate(-40 -40)');
    expect(played.querySelector('.oak-trip-tag > .oak-tag')?.getAttribute('transform')).toBe('translate(0 0) scale(2) translate(0 0)');
  });
});
