import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOnce } from './frame-once';

let frames: FrameRequestCallback[];

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames[id - 1] = () => undefined;
  });
});
afterEach(() => vi.unstubAllGlobals());

const flush = (): void => frames.splice(0).forEach((cb) => cb(0));

describe('frameOnce', () => {
  it('junta las peticiones de un mismo cuadro en una sola llamada', () => {
    const work = vi.fn();
    const once = frameOnce(work);
    for (let i = 0; i < 30; i++) once.request();
    expect(work).not.toHaveBeenCalled();
    flush();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('acepta otra petición después de correr', () => {
    const work = vi.fn();
    const once = frameOnce(work);
    once.request();
    flush();
    once.request();
    flush();
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('cancel evita la llamada pendiente', () => {
    const work = vi.fn();
    const once = frameOnce(work);
    once.request();
    once.cancel();
    flush();
    expect(work).not.toHaveBeenCalled();
  });
});
