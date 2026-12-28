// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { useDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { setupDom } from '../../../test/setup-dom';
import { Playback } from '../../canvas/player/playback';
import { usePlayer, type Played } from '../../canvas/player/store';
import { useTimeline } from '../../canvas/player/timeline-store';
import { setActiveCanvas } from '../../canvas/registry';
import { useTraceRun } from '../../cases/trace-play-run';
import { CANVAS_PRESS } from '../../ui/usePopover';
import { lineWith } from './test/examples';
import { playTarget, useFrameAtCaret, useRunningLines } from './index';

interface SheetRequest {
  file: string;
  text: string;
  format: string;
}
const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest) => Promise<{ svg: string }>>());
vi.mock('../../../drawing/index', () => ({ drawing: { preview: vi.fn(), convert: vi.fn(), sheet: sheetMock, start: vi.fn() } }));

const seek = vi.hoisted(() => vi.fn<(ms: number) => void>());
const remove = vi.hoisted(() => vi.fn<() => void>());
vi.mock('../../canvas/player/scene-stage', async (original) => ({ ...(await original<typeof import('../../canvas/player/scene-stage')>()), mountScene: () => ({ seek, remove }) }));

setupDom();

const TEXT = `architecture right format 3
motion latido 400ms
  at 0% [scale: 1]
  at 50% [scale: 1.1]
  at 100% [scale: 1]
motion sola 1s
  at 0% [x: 0]
packet p "P"
api "API"
base "Base"
api -> base
animate scene
  step api hold 1s
  step base
    send p api -> base [over: 400ms]
    play latido on base
scenario bien
  step
    send p api -> base [over: 1s]
on tap api
  hide base
`;
const line = (words: string, from?: number): number => lineWith(TEXT, words, from);
const caret = (words: string): number => TEXT.indexOf(words) + 1;

const TIMELINE: PlayedTimeline = { totalMs: 1400, loop: true, steps: [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 400 }] };
const OWN: Played = { timeline: TIMELINE, isOwn: true, hasSpeed: false, showing: { kind: 'own' } };

beforeEach(async () => {
  usePlayer.getState().close();
  useTimeline.getState().leave();
  useTimeline.setState({ pick: undefined });
  useTraceRun.setState({ isOn: false, atMs: undefined });
  useDoc.setState({ file: 'a.oak', text: TEXT, saved: TEXT, page: undefined });
  usePreview.setState({ html: (await renderDiagram(parseDiagram(parseOak(TEXT).data))).svg });
  for (const mock of [sheetMock, seek, remove]) mock.mockReset();
  sheetMock.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
});

describe('playTarget', () => {
  it('asks the player for each thing', () => {
    playTarget({ kind: 'animation' });
    expect(usePlayer.getState()).toMatchObject({ preset: 'scene', from: undefined, isTrying: false, motion: undefined });
    playTarget({ kind: 'step', index: 1 });
    expect(usePlayer.getState()).toMatchObject({ preset: 'scene', from: 1, last: 'scene' });
    playTarget({ kind: 'case', id: 'bien', from: 0 });
    expect(usePlayer.getState()).toMatchObject({ isTrying: true, first: { caseId: 'bien', from: 0 } });
    playTarget({ kind: 'tap', on: 'api' });
    expect(usePlayer.getState()).toMatchObject({ isTrying: true, first: { tap: 'api' } });
    const { run } = usePlayer.getState();
    playTarget({ kind: 'motion', name: 'latido' });
    expect(usePlayer.getState()).toMatchObject({ preset: 'scene', isTrying: false, first: undefined, motion: 'latido', run: run + 1 });
    playTarget({ kind: 'animation' });
    expect(usePlayer.getState().motion).toBeUndefined();
  });
});

describe('useRunningLines', () => {
  /** A clock that the test moves. */
  let now = 0;
  const playbackOf = (timeline: PlayedTimeline): Playback => {
    now = 0;
    return new Playback({ getAnimations: () => [] }, timeline, { clock: () => now });
  };
  const running = () => {
    let renders = 0;
    const { result, unmount } = renderHook(() => {
      renders++;
      return useRunningLines(TEXT);
    });
    return { lines: () => [...result.current].sort((a, b) => a - b), renders: () => renders, unmount };
  };

  it('follows the player, and renders only when the lines change', async () => {
    const { lines, renders } = running();
    expect(lines()).toEqual([]);
    const playback = playbackOf(TIMELINE);
    act(() => {
      usePlayer.getState().play('scene');
      usePlayer.getState().setPlayback(playback, OWN);
    });
    await waitFor(() => expect(lines()).toEqual([line('step api')]));
    const before = renders();
    for (now = 100; now < 900; now += 100) await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(renders()).toBe(before);
    now = 1100;
    await waitFor(() => expect(lines()).toEqual([line('step base'), line('send p'), line('play latido')]));
    act(() => playback.pause());
    await waitFor(() => expect(lines()).toEqual([]));
    act(() => playback.play());
    await waitFor(() => expect(lines()).toHaveLength(3));
    act(() => usePlayer.getState().close());
    expect(lines()).toEqual([]);
  });

  it('says the lines of the case, of the tap and of the animation that plays alone', async () => {
    const { lines } = running();
    const timeline: PlayedTimeline = { totalMs: 1000, loop: false, steps: [{ startMs: 0, holdMs: 1000 }] };
    const show = (showing: Played['showing']): void => act(() => usePlayer.getState().setPlayback(playbackOf(timeline), { timeline, isOwn: false, hasSpeed: false, ...(showing ? { showing } : {}) }));
    act(() => playTarget({ kind: 'case', id: 'bien' }));
    show({ kind: 'case', id: 'bien' });
    await waitFor(() => expect(lines()).toEqual([line('scenario') + 1, line('scenario') + 2]));
    show({ kind: 'tap', id: 'api', name: 'API' });
    await waitFor(() => expect(lines()).toEqual([line('on tap'), line('on tap') + 1]));
    act(() => playTarget({ kind: 'motion', name: 'latido' }));
    show(undefined);
    await waitFor(() => expect(lines()).toEqual([line('motion latido')]));
  });

  it('follows the cursor of the steps that play in the drawing', async () => {
    const { lines } = running();
    act(() => useTimeline.setState({ playing: true, atMs: 1100 }));
    await waitFor(() => expect(lines()).toContain(line('step base')));
    act(() => useTimeline.getState().leave());
    expect(lines()).toEqual([]);
  });
});

describe('useFrameAtCaret', () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  beforeEach(() => {
    setActiveCanvas({ svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal: () => undefined });
    return () => setActiveCanvas(undefined);
  });
  const frame = (offset: number | undefined) => renderHook(({ at, text }) => useFrameAtCaret(text, at), { initialProps: { at: offset, text: TEXT } });

  it('shows the instant of the line, still, and says which one it is', async () => {
    const { result, rerender } = frame(caret('at 50%'));
    await waitFor(() => expect(result.current).toBe('Cuadro 50%'));
    expect(JSON.parse(sheetMock.mock.calls[0]?.[0].text ?? '')).toMatchObject({ animate: { loop: false, steps: [{ actions: [{ do: 'play', motion: 'latido', on: 'base', times: 1 }] }] } });
    expect(seek).toHaveBeenLastCalledWith(200);
    rerender({ at: caret('at 100%'), text: TEXT });
    expect(result.current).toBe('Cuadro 100%');
    expect(seek).toHaveBeenLastCalledWith(399);
    expect(sheetMock).toHaveBeenCalledOnce();
    rerender({ at: caret('motion latido'), text: TEXT });
    expect(result.current).toBeUndefined();
    expect(remove).toHaveBeenCalled();
  });

  it('is nothing out of a point, and in an animation that nobody uses', async () => {
    for (const at of [undefined, 0, caret('at 0% [x: 0]'), caret('step base')]) expect(frame(at).result.current).toBeUndefined();
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(sheetMock).not.toHaveBeenCalled();
  });

  it('keeps what it shows while a change is drawn', async () => {
    const { result, rerender } = frame(caret('at 50%'));
    await waitFor(() => expect(result.current).toBe('Cuadro 50%'));
    const text = TEXT.replace('at 50%', 'at 55%');
    act(() => useDoc.setState({ text }));
    rerender({ at: caret('at 50%'), text });
    expect(result.current).toBe('Cuadro 55%');
    expect(seek).toHaveBeenLastCalledWith(expect.closeTo(220));
    await waitFor(() => expect(sheetMock).toHaveBeenCalledTimes(2));
  });

  it('gives way to the player, to the steps, to a trace and to who edits the canvas', async () => {
    const code = document.body.appendChild(document.createElement('textarea'));
    code.focus();
    const { result, unmount } = frame(caret('at 50%'));
    const isSeen = () => waitFor(() => expect(result.current).toBe('Cuadro 50%'));
    await isSeen();
    act(() => usePlayer.getState().play('scene'));
    expect(result.current).toBeUndefined();
    act(() => usePlayer.getState().close());
    await isSeen();
    act(() => useTimeline.getState().seek(100));
    expect(result.current).toBeUndefined();
    act(() => useTimeline.getState().leave());
    await isSeen();
    act(() => useTraceRun.setState({ isOn: true, atMs: 0 }));
    expect(result.current).toBeUndefined();
    act(() => useTraceRun.setState({ isOn: false, atMs: undefined }));
    await isSeen();
    act(() => void window.dispatchEvent(new Event(CANVAS_PRESS)));
    expect(result.current).toBeUndefined();
    act(() => useDoc.setState({ text: `${TEXT}\n` }));
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(result.current).toBeUndefined();
    act(() => void code.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    await isSeen();
    remove.mockClear();
    unmount();
    expect(remove).toHaveBeenCalledOnce();
    code.remove();
  });
});
