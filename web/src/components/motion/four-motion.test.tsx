// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import type { Call } from '../canvas/player/edit-action';
import { makePlayable } from '../canvas/player/played';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { useReady } from '../ready/store';
import { withBrand } from '../styles/pack-fixture';
import { editActions } from './effect-actions';
import { useEffectsPanel, useOwnKind, useTransitionsPanel, type OwnKind } from './four-store';
import { MotionPanel } from './MotionPanel';
import { needsDrawing, sampleDoc } from './sample-doc';
import { useMotionPanel } from './store';

setupDom();

vi.mock('../canvas/player/played', () => ({ makePlayable: vi.fn(() => Promise.resolve({ svg: new Blob(['<svg/>']), timeline: undefined })) }));

const FLOW: JsonObject = {
  type: 'flow',
  format: 4,
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }] } },
  transitions: { caida: { durationMs: 400, frames: [{ at: 0, opacity: 0, y: -20 }, { at: 100, opacity: 1, y: 0 }] } },
  effects: { alerta: { actions: [{ do: 'play', motion: 'latido', on: 'target' }] } },
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  animate: { preset: 'scene', steps: [{ label: 'uno', actions: [{ do: 'run', effect: 'alerta', on: 'a' }, { do: 'show', on: ['b'], with: 'caida' }] }] },
};

const steps = (): number => useDoc.getState().past.length;
const undo = (): void => act(() => useDoc.getState().undo());
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const effect = (name = 'alerta'): unknown => getAt(docNow(), `effects.${name}.actions`);
const actionRows = (): HTMLElement[] => within(screen.getByRole('list', { name: 'Acciones' })).getAllByRole('listitem');
const isWhole = (): void => expect(() => readDiagram(docNow())).not.toThrow();

function open(kind: OwnKind, doc: JsonObject = FLOW): void {
  openPartDoc(doc, 'flow');
  useOwnKind.getState().setKind(kind);
  render(<MotionPanel />);
}

beforeEach(() => {
  URL.createObjectURL = () => 'blob:muestra';
  URL.revokeObjectURL = () => undefined;
  vi.mocked(makePlayable).mockClear();
  for (const store of [useMotionPanel, useTransitionsPanel, useEffectsPanel]) store.setState({ open: false, editing: undefined });
  useReady.setState({ view: undefined });
});

describe('the kinds of the library', () => {
  it('goes from the animations to the transitions and the effects of the file', async () => {
    open('motions');
    expect(button('Cambiar la animación latido')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Transiciones' }));
    expect(button('Cambiar la transición caida')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Efectos' }));
    expect(button('Cambiar el efecto alerta')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Efectos' }));
  });
});

describe('a transition', () => {
  it('is made with two points, and has the editor of points of the animations', async () => {
    open('transitions');
    await userEvent.click(button('Nueva transición'));
    await userEvent.type(screen.getByLabelText('Nombre de la transición'), 'subida{Enter}');
    expect(steps()).toBe(1);
    expect(within(screen.getByRole('group', { name: 'Puntos de la transición' })).getAllByRole('button')).toHaveLength(2);
    const duration = screen.getByLabelText('Duración', { selector: 'input:not([type=range])' });
    await userEvent.clear(duration);
    await userEvent.type(duration, '900{Enter}');
    expect(getAt(docNow(), 'transitions.subida.durationMs')).toBe(900);
    isWhole();
  });

  it('takes its new name to the steps, and says where it is used', async () => {
    open('transitions');
    await userEvent.click(button('Cambiar la transición caida'));
    const name = screen.getByLabelText('Nombre de la transición');
    await userEvent.clear(name);
    await userEvent.type(name, 'golpe{Enter}');
    expect(getAt(docNow(), 'animate.steps.0.actions.1.with')).toBe('golpe');
    expect(steps()).toBe(1);
    expect(document.body.textContent).not.toContain('Aún no se usa');
    await userEvent.click(button('Volver a la lista de transiciones'));
    expect(document.activeElement).toBe(button('Cambiar la transición golpe'));
  });
});

describe('an effect', () => {
  const openEffect = async (doc?: JsonObject): Promise<void> => {
    open('effects', doc);
    await userEvent.click(button('Cambiar el efecto alerta'));
  };

  it('is made empty, and gets its first action on the piece that runs it', async () => {
    open('effects');
    await userEvent.click(button('Nuevo efecto'));
    await userEvent.type(screen.getByLabelText('Nombre del efecto'), 'aviso{Enter}');
    expect(effect('aviso')).toEqual([]);
    await userEvent.click(button(/Cambiar$/));
    expect(effect('aviso')).toMatchObject([{ do: 'set', on: 'target' }]);
    expect(steps()).toBe(2);
    isWhole();
  });

  it('does not offer what an effect cannot do', async () => {
    await openEffect();
    const offered = within(screen.getByRole('group', { name: 'Agregar una acción' })).getAllByRole('button').map((chip) => chip.textContent);
    expect(offered).toContain('Animar');
    for (const kind of ['Enviar', 'Ejecutar', 'Dato']) expect(offered).not.toContain(kind);
  });

  it('adds, moves, nests and removes its actions, each in one step', async () => {
    await openEffect();
    const add = within(screen.getByRole('group', { name: 'Agregar una acción' }));
    await userEvent.click(add.getByRole('button', { name: /Ocultar/ }));
    expect((effect() as Action[]).map((action) => action.do)).toEqual(['play', 'hide']);
    expect(steps()).toBe(1);
    const second = (): HTMLElement => actionRows()[1] as HTMLElement;
    await userEvent.click(within(second()).getByRole('button', { name: 'Subir la acción' }));
    expect((effect() as Action[]).map((action) => action.do)).toEqual(['hide', 'play']);
    undo();
    expect((effect() as Action[]).map((action) => action.do)).toEqual(['play', 'hide']);
    const door = within(second()).getAllByRole('button')[0] as HTMLElement;
    if (door.getAttribute('aria-expanded') !== 'true') await userEvent.click(door);
    await userEvent.click(within(second()).getByRole('button', { name: /Quitar|Eliminar/ }));
    expect((effect() as Action[]).map((action) => action.do)).toEqual(['play']);
    expect(document.activeElement).toBe(screen.getByRole('list', { name: 'Acciones' }));
  });

  it('brings what a new action needs in the same step', async () => {
    const { motions: _motions, ...rest } = FLOW;
    await openEffect({ ...rest, effects: { alerta: { actions: [{ do: 'hide', on: ['target'] }] } } });
    await userEvent.click(within(screen.getByRole('group', { name: 'Agregar una acción' })).getByRole('button', { name: /Animar/ }));
    const [, added] = effect() as Action[];
    expect(added).toMatchObject({ do: 'play', on: 'target' });
    expect(steps()).toBe(1);
    isWhole();
  });

  it('goes with its new name to the steps', async () => {
    await openEffect();
    const name = screen.getByLabelText('Nombre del efecto');
    await userEvent.clear(name);
    await userEvent.type(name, 'sirena{Enter}');
    expect(getAt(docNow(), 'animate.steps.0.actions.0.effect')).toBe('sirena');
    expect(steps()).toBe(1);
  });

  it('plays its actions on a sample', async () => {
    await openEffect();
    await waitFor(() => expect(screen.getByRole('img', { name: 'Muestra de alerta' })).toBeTruthy());
    const [source] = vi.mocked(makePlayable).mock.calls.at(-1) ?? [];
    const doc: unknown = JSON.parse(source?.text ?? '{}');
    expect(doc).toMatchObject({ format: 4, effects: { 'oak-sample': { actions: [{ do: 'play', motion: 'latido', on: 'target' }] } } });
  });
});

describe('what comes out of the piece', () => {
  const write = (label: string, text: string): Promise<void> => userEvent.type(screen.getByLabelText(label, { selector: 'input:not([type=range])' }), `${text}{Enter}`);
  const openMotion = async (doc: JsonObject = FLOW): Promise<void> => {
    open('motions', doc);
    await userEvent.click(button('Cambiar la animación latido'));
  };
  const latido = (key: string): unknown => getAt(docNow(), `motions.latido.${key}`);

  it('has sparks with their colour and figure, rings and a shine', async () => {
    await openMotion();
    expect(screen.queryByText('Figura de las chispas')).toBeNull();
    await write('Chispas', '12');
    expect(latido('burst')).toBe(12);
    expect(steps()).toBe(1);
    await userEvent.selectOptions(screen.getByLabelText('Figura de las chispas'), 'star');
    expect(latido('burstFigure')).toBe('star');
    await write('Anillos', '2');
    await userEvent.click(screen.getByLabelText('Destello'));
    expect(latido('ripple')).toBe(2);
    expect(latido('shine')).toBe(true);
    isWhole();
  });

  it('a copy has them too, in one step', async () => {
    const sparks = { burst: 8, burstColor: '#ff0000', burstFigure: 'heart', ripple: 2, shine: true };
    const latidoWith = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }], ...sparks };
    open('motions', { ...FLOW, motions: { latido: latidoWith } });
    await userEvent.click(button(/^Duplicar/));
    const all = Object.values(getAt(docNow(), 'motions') as Record<string, unknown>);
    expect(all).toEqual([latidoWith, latidoWith]);
    expect(steps()).toBe(1);
  });
});

describe('the small drawing', () => {
  const PLAY: Action = { do: 'play', motion: 'latido', on: 'target' };
  const definitions = { format: 3, colors: {}, styles: {}, motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }] } } };

  it('is of format 4 also for a file of an older one, and has a connection when an action asks for it', () => {
    expect(sampleDoc([PLAY], definitions)).toMatchObject({ format: 4, nodes: [{ id: 'target' }], edges: [] });
    expect(sampleDoc([{ do: 'play', motion: 'latido', on: { from: 'target', to: 'target' } }], definitions)).toMatchObject({ edges: [{ from: 'a', to: 'b' }] });
    expect(() => readDiagram(sampleDoc([PLAY], definitions))).not.toThrow();
  });

  it('is for what a box alone cannot show', () => {
    expect(needsDrawing({ durationMs: 1, frames: [{ at: 0, scale: 1 }] })).toBe(false);
    expect(needsDrawing({ durationMs: 1, frames: [{ at: 0, glow: 4 }] })).toBe(true);
    expect(needsDrawing({ durationMs: 1, frames: [], burst: 8 })).toBe(true);
  });

  it('the edits of the actions say why they are refused, and the last action leaves an empty list', () => {
    const remove: Call = { name: 'animation_edit', args: { action: 'remove_action', step: 0, path: [0] } };
    expect(editActions([PLAY], definitions, [remove])).toEqual({ actions: [] });
    const bad = editActions([PLAY], definitions, [{ name: 'animation_edit', args: { action: 'update_action', step: 0, path: [0], changes: { motion: 'nada' } } }]);
    expect('refused' in bad && bad.refused).toMatch(/nada/);
  });
});

it('the lists of a step offer the effects and the transitions of a package', async () => {
  const file = withBrand(FLOW);
  open('effects', file);
  await userEvent.click(button('Cambiar el efecto alerta'));
  await userEvent.click(within(actionRows()[0] as HTMLElement).getAllByRole('button')[0] as HTMLElement);
  const options = within(screen.getByLabelText('Animación')).getAllByRole('option').map((option) => option.textContent);
  expect(options.sort()).toEqual(['hop', 'latido']);
});
