// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { formatOf } from '../../../spec/codec';
import { useDoc } from '../../../store/doc';
import { useWorkspace } from '../../../store/workspace';
import { liveFile, setupDom, stubFetch } from '../../../test/setup-dom';
import { handleCanvasKey } from '../../../hooks/useCanvasKeys';
import { useSelection } from '../../../store/selection';
import { useTools } from '../../../store/tools';
import { ActionsProvider } from '../../shell/actions/catalog';
import { ActionButton } from '../../ui/Isle';
import { useActions } from '../../shell/actions/catalog';
import { useShortcuts } from '../../../hooks/useShortcuts';
import { Playback } from './playback';
import { PlayerDock } from './PlayerDock';
import { PlayerStage } from './PlayerStage';
import { useAnimationPanel, usePlayer } from './store';
import { useTimeline } from './timeline-store';

interface SheetRequest {
  file: string;
  text: string;
  page?: string;
  format: string;
  options: { motion?: string };
}

interface SheetResult {
  kind: 'sheet';
  html: string;
  svg: string;
  name: string;
  loopMs: number;
  timeline?: PlayedTimeline;
}

const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest, signal?: AbortSignal) => Promise<SheetResult>>());
vi.mock('../../../drawing/index', () => ({ drawing: { preview: vi.fn(), convert: vi.fn(), sheet: sheetMock, start: vi.fn() } }));

setupDom();

const DOC_TEXT = 'flow\n  a -> b\n';

const heard = vi.fn((_key: string) => undefined);

/** The dock as the workbench has it: the button to play, or the player. */
function Dock() {
  const actions = useActions();
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  return isPlaying ? <PlayerDock /> : <ActionButton action={actions.play} />;
}

function Harness() {
  useShortcuts();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      heard(e.key);
      handleCanvasKey(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <ActionsProvider>
      <PlayerStage />
      <Dock />
      <textarea aria-label="codigo" />
    </ActionsProvider>
  );
}

const stage = () => screen.queryByRole('region', { name: 'Reproductor' });

function server(fail = false) {
  sheetMock.mockReset();
  if (fail) sheetMock.mockRejectedValue(new Error('sin navegador'));
  else sheetMock.mockResolvedValue({ kind: 'sheet', html: '', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', name: 'plano', loopMs: 0 });
  return stubFetch(() => new Response('inesperado', { status: 500 }));
}

const motions = (): Array<string | undefined> =>
  sheetMock.mock.calls.map((call) => call[0]).filter((request) => request.format === 'svg-animated').map((request) => request.options.motion);

describe('PlayerStage', () => {
  const revoke = vi.fn((_url: string) => undefined);

  beforeEach(() => {
    usePlayer.getState().close();
    usePlayer.setState({ last: 'walkthrough', speed: 1 });
    heard.mockClear();
    revoke.mockClear();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((_blob: Blob) => 'blob:oak-player') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
    useWorkspace.setState({ files: [liveFile('plano.oak', 'flow', formatOf('plano.oak'))], current: 'plano.oak' });
    useDoc.setState({ file: 'plano.oak', text: DOC_TEXT, saved: DOC_TEXT, saveState: 'saved' });
  });

  it('abre con el preajuste elegido y pide el SVG animado en el navegador', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Reproducir' }));

    const frame = await screen.findByTitle('Reproducción: Recorrido');
    expect(frame.getAttribute('src')).toBe('blob:oak-player');
    expect(sheetMock).toHaveBeenCalledWith(
      { file: 'plano.oak', text: DOC_TEXT, format: 'svg-animated', options: { motion: 'walkthrough' } },
      expect.any(AbortSignal),
    );
    expect(calls.filter((call) => call.url.startsWith('/api/'))).toEqual([]);
  });

  it('cambiar de preajuste y repetir piden de nuevo', async () => {
    server();
    const user = userEvent.setup();
    usePlayer.getState().play('build');
    render(<Harness />);
    await screen.findByTitle('Reproducción: Construir');
    await user.click(screen.getByRole('button', { name: 'Pulso' }));
    await screen.findByTitle('Reproducción: Pulso');
    await user.click(screen.getByRole('button', { name: 'Repetir' }));
    await waitFor(() => expect(motions()).toEqual(['build', 'pulse', 'pulse']));
    expect(screen.getByRole('button', { name: 'Pulso' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('se cierra con Esc y con el botón, y libera la URL', async () => {
    server();
    const user = userEvent.setup();
    usePlayer.getState().play('pulse');
    render(<Harness />);
    await screen.findByTitle('Reproducción: Pulso');
    await user.keyboard('{Escape}');
    expect(stage()).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:oak-player');

    act(() => usePlayer.getState().play('build'));
    await screen.findByTitle('Reproducción: Construir');
    await user.click(screen.getByRole('button', { name: 'Cerrar la reproducción' }));
    expect(stage()).toBeNull();
    expect(usePlayer.getState()).toMatchObject({ playback: undefined, played: undefined, loading: false });
  });

  it('muestra el error del dibujo local', async () => {
    server(true);
    usePlayer.getState().play('build');
    render(<Harness />);
    expect((await screen.findByRole('alert')).textContent).toContain('sin navegador');
  });

  it('desde un paso dice cuál es, y repetir y cambiar de preajuste lo conservan', async () => {
    server();
    const user = userEvent.setup();
    usePlayer.getState().play('walkthrough', 1);
    render(<Harness />);
    expect(stage()?.getAttribute('aria-description')).toBe('Reproducir desde el paso 2');
    await screen.findByTitle('Reproducción: Recorrido');
    await user.click(screen.getByRole('button', { name: 'Construir' }));
    expect(stage()?.getAttribute('aria-description')).toBe('Reproducir desde el paso 2');
    expect(usePlayer.getState()).toMatchObject({ preset: 'build', from: 1 });
  });

  describe('con el dibujo cargado', () => {
    const TIMELINE: PlayedTimeline = { totalMs: 3000, loop: true, steps: [{ startMs: 0, holdMs: 1000, label: 'Sale' }, { startMs: 1000, holdMs: 2000 }] };

    async function open(from?: number) {
      server();
      sheetMock.mockResolvedValue({ kind: 'sheet', html: '', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', name: 'plano', loopMs: 3000, timeline: TIMELINE });
      const clock = { currentTime: 0, playbackRate: 1, play: vi.fn(), pause: vi.fn() };
      usePlayer.getState().play('scene', from);
      render(<Harness />);
      const frame = await screen.findByTitle('Reproducción: Escena');
      Object.defineProperty(frame, 'contentDocument', { value: { getAnimations: () => [clock], querySelector: () => null } });
      fireEvent.load(frame);
      await screen.findByText(/^\d de 2/);
      return { clock, frame, user: userEvent.setup() };
    }

    it('no deja correr scripts en el dibujo y empieza en el paso pedido', async () => {
      const { clock, frame } = await open(1);
      expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
      expect(clock.currentTime).toBe(1000);
      expect(screen.getByText('2 de 2')).toBeTruthy();
    });

    it('pausa, sigue, cambia de paso y va al tiempo de la barra', async () => {
      const { clock, user } = await open();
      expect(screen.getByText('1 de 2: Sale')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Paso anterior' })).toHaveProperty('disabled', true);
      await user.click(screen.getByRole('button', { name: 'Pausar' }));
      expect(clock.pause).toHaveBeenCalled();
      await user.click(await screen.findByRole('button', { name: 'Reproducir' }));
      expect(usePlayer.getState().playback?.playing).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Paso siguiente' }));
      expect(clock.currentTime).toBe(1000);
      fireEvent.change(screen.getByRole('slider', { name: 'Tiempo' }), { target: { value: '2500' } });
      expect(clock.currentTime).toBe(2500);
      expect(usePlayer.getState().playback?.playing).toBe(false);
      await waitFor(() => expect(screen.getByRole('slider', { name: 'Tiempo' }).getAttribute('aria-valuetext')).toBe('2,5 de 3,0 s'));
    });

    it('muestra solo un paso', async () => {
      const { clock, user } = await open();
      await user.click(screen.getByRole('button', { name: 'Solo este paso' }));
      act(() => {
        clock.currentTime = 1200;
      });
      await waitFor(() => expect(usePlayer.getState().playback?.playing).toBe(false));
      expect(clock.currentTime).toBe(999);
    });
  });

  it('cambia la velocidad de lo que se mueve, y la guarda para la siguiente vez', async () => {
    server();
    sheetMock.mockResolvedValue({ kind: 'sheet', html: '', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', name: 'plano', loopMs: 3000, timeline: { totalMs: 3000, loop: true, steps: [] } });
    const clock = { currentTime: 0, playbackRate: 1, play: vi.fn(), pause: vi.fn() };
    const user = userEvent.setup();
    usePlayer.getState().play('walkthrough');
    render(<Harness />);
    const frame = await screen.findByTitle('Reproducción: Recorrido');
    Object.defineProperty(frame, 'contentDocument', { value: { getAnimations: () => [clock], querySelector: () => null } });
    fireEvent.load(frame);
    await user.click(screen.getByRole('button', { name: 'Velocidad: 1×' }));
    await waitFor(() => expect(clock.playbackRate).toBe(2));
    await user.click(screen.getByRole('button', { name: 'Velocidad: 2×' }));
    await waitFor(() => expect(clock.playbackRate).toBe(0.5));
    expect(screen.getByRole('button', { name: 'Velocidad: 0,5×' })).toBeTruthy();
  });

  it('abre el panel de los pasos sin dejar de reproducir', async () => {
    server();
    const user = userEvent.setup();
    usePlayer.getState().play('build');
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Editar los pasos' }));
    expect(useAnimationPanel.getState().open).toBe(true);
    expect(stage()).toBeTruthy();
  });

  it('pedir lo mismo otra vez lo empieza de nuevo', async () => {
    server();
    usePlayer.getState().play('build', 0);
    render(<Harness />);
    await waitFor(() => expect(motions()).toEqual(['build']));
    act(() => usePlayer.getState().play('build', 0));
    await waitFor(() => expect(motions()).toEqual(['build', 'build']));
  });

  describe('el teclado', () => {
    it('va al reproductor al abrir y vuelve a quien lo abrió al cerrar', async () => {
      server();
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Reproducir' }));
      expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Controles de la reproducción' }));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reproducir' })));
    });

    it('se queda en el código de quien lo escribe', () => {
      server();
      render(
        <div data-keeps-keyboard>
          <textarea aria-label="código" />
        </div>,
      );
      render(<Harness />);
      const code = screen.getByRole('textbox', { name: 'código' });
      act(() => code.focus());
      act(() => usePlayer.getState().play('build'));
      expect(screen.getByRole('group', { name: 'Controles de la reproducción' })).toBeTruthy();
      expect(document.activeElement).toBe(code);
    });

    it('no se queda en la página del dibujo', async () => {
      server();
      usePlayer.getState().play('build');
      render(<Harness />);
      const frame = await screen.findByTitle('Reproducción: Construir');
      frame.focus();
      expect(document.activeElement).toBe(frame);
      fireEvent.blur(window);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Controles de la reproducción' })));
    });

    it('no cambia el dibujo que está debajo', async () => {
      server();
      const user = userEvent.setup();
      const undo = vi.fn();
      useDoc.setState({ undo });
      useSelection.setState({ selection: { kind: 'node', ids: ['a'] } });
      usePlayer.getState().play('build');
      render(<Harness />);
      for (const key of ['{Delete}', '{Backspace}', '{ArrowLeft}', '{ArrowDown}', 'r', 'g', '{F2}', '{Control>}z{/Control}', '{Control>}d{/Control}', '{Control>}v{/Control}']) await user.keyboard(key);
      expect(heard.mock.calls.flat().filter((key) => key !== 'Control')).toEqual([]);
      expect(undo).not.toHaveBeenCalled();
      expect(useDoc.getState().text).toBe(DOC_TEXT);
      expect(useTools.getState().tool).toBe('select');

      await user.keyboard('+');
      expect(heard).toHaveBeenCalledWith('+');
      act(() => usePlayer.getState().close());
      await user.keyboard('{Control>}z{/Control}');
      expect(undo).toHaveBeenCalledOnce();
    });

    it('sigue siendo de quien escribe en el código, también Esc', async () => {
      server();
      const user = userEvent.setup();
      usePlayer.getState().play('build');
      render(<Harness />);
      const code = screen.getByRole('textbox', { name: 'codigo' });
      await user.type(code, 'a b{Escape}');
      expect(code).toHaveProperty('value', 'a b');
      expect(stage()).toBeTruthy();
    });

    it('la barra espaciadora pausa y sigue', async () => {
      server();
      const user = userEvent.setup();
      usePlayer.getState().play('build');
      render(<Harness />);
      await screen.findByTitle('Reproducción: Construir');
      const real = new Playback({ getAnimations: () => [{ currentTime: 0, play: () => undefined, pause: () => undefined }] }, { totalMs: 1000, loop: true, steps: [] });
      act(() => usePlayer.getState().setPlayback(real));
      await user.keyboard(' ');
      expect(real.playing).toBe(false);
      await user.keyboard(' ');
      expect(real.playing).toBe(true);
    });
  });

  it('se cierra cuando la persona necesita el lienzo', () => {
    server();
    render(<Harness />);
    act(() => usePlayer.getState().play('build'));
    act(() => useTools.getState().setTool('rect'));
    expect(stage()).toBeNull();
    act(() => useTools.getState().setTool('select'));
    act(() => usePlayer.getState().play('build'));
    act(() => useTools.getState().setFindOpen(true));
    expect(stage()).toBeNull();
    act(() => usePlayer.getState().play('build'));
    act(() => useTimeline.setState({ pick: { want: 'one', onDone: () => undefined } }));
    expect(stage()).toBeNull();
  });
});
