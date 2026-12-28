// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import themeCss from 'oak-format/assets/theme.css?raw';
import { timelineCss } from 'oak-format/engine/motion/css.js';
import type { MotionGraph, Timeline } from 'oak-format/engine/motion/types.js';
import { animationBindings, applyFrameTime, frames, stripReducedMotion, stripReducedMotionCss } from './frames';

vi.mock('./fonts', () => ({ fontFaceCss: vi.fn(async () => '@font-face{}') }));

const SHEET_HTML =
  '<!doctype html><html><head><link href="https://fonts.googleapis.com/css2?family=Lato" rel="stylesheet"></head><body><div class="oak-sheet"><div id="a"></div><div id="b"></div></div></body></html>';

class FakeImage {
  src = '';
  decode(): Promise<void> {
    imageSources.push(this.src);
    return Promise.resolve();
  }
}

let imageSources: string[] = [];
let fillRects: Array<{ width: number; height: number }> = [];
let clearCalls = 0;
let drawCalls = 0;

function imageDataOf(width: number, height: number): ImageData {
  return { width, height, colorSpace: 'srgb', data: new Uint8ClampedArray(width * height * 4) };
}

function rect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height }),
  };
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  imageSources = [];
  fillRects = [];
  clearCalls = 0;
  drawCalls = 0;
  vi.stubGlobal('Image', FakeImage);
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, type: string) {
      if (type !== '2d') return null;
      const ctx = {
        fillStyle: '',
        fillRect: vi.fn((_x: number, _y: number, width: number, height: number) => {
          fillRects.push({ width, height });
        }),
        clearRect: vi.fn(() => {
          clearCalls++;
        }),
        drawImage: vi.fn(() => {
          drawCalls++;
        }),
        getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => imageDataOf(width, height)),
      };
      return ctx;
    },
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: originalGetContext });
});

function installFrame(): { doc: Document; frame: HTMLIFrameElement } {
  const frame = document.createElement('iframe');
  const doc = document.implementation.createHTMLDocument('');
  Object.defineProperty(frame, 'contentDocument', { configurable: true, value: doc });
  const real = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => (tag === 'iframe' ? frame : real(tag, options)));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(100, 50));
  return { doc, frame };
}

describe('stripReducedMotion', () => {
  it('unwraps no-preference and removes reduce blocks from theme.css', () => {
    expect(themeCss).toContain('prefers-reduced-motion');
    const css = stripReducedMotionCss(themeCss);
    expect(css).not.toContain('prefers-reduced-motion');
    expect(css).toContain('@keyframes oak-flow');
    expect(css).toContain('.oak-on > .oak-march');
  });

  it('unwraps the timeline rules of src/motion/css.ts so they play without the media query', () => {
    const graph: MotionGraph = {
      nodes: [
        { key: 'a', box: { x: 0, y: 0, width: 10, height: 10 } },
        { key: 'b', box: { x: 20, y: 0, width: 10, height: 10 } },
      ],
      edges: [
        { index: 0, from: 'a', to: 'b', both: false },
        { index: 1, from: 'a', to: 'b', both: false },
      ],
      width: 40,
      height: 20,
    };
    const timeline: Timeline = {
      preset: 'pulse',
      steps: [{ nodes: ['a', 'b'], edges: [0, 1], startMs: 0, holdMs: 1800 }],
      totalMs: 1800,
      loop: true,
    };
    const css = timelineCss(timeline, graph);
    expect(css).toContain('prefers-reduced-motion');
    const stripped = stripReducedMotionCss(css);
    expect(stripped).not.toContain('prefers-reduced-motion');
    expect(stripped).toContain('animation-delay:-112.5ms');
    expect(stripped).not.toContain('display:none');
  });

  it('changes only the style blocks of the document', () => {
    const html = '<html class="oak-animated"><head><style>@media (prefers-reduced-motion: no-preference){.a{animation:x 1s linear infinite}}</style></head><body><p>prefers-reduced-motion</p></body></html>';
    const out = stripReducedMotion(html);
    expect(out).toContain('<html class="oak-animated">');
    expect(out).toContain('<p>prefers-reduced-motion</p>');
    expect(out).toContain('.a{animation:x 1s linear infinite}');
    expect(out).not.toContain('@media (prefers-reduced-motion');
  });
});

describe('animation frame delays', () => {
  it('keeps each element own delay and shifts it by the frame time', () => {
    const doc = document.implementation.createHTMLDocument('');
    const a = doc.createElement('div');
    const b = doc.createElement('div');
    doc.body.append(a, b);
    const animations = [
      { animationName: 'oak-march', effect: { target: a, getTiming: () => ({ delay: 0 }) } },
      { animationName: 'oak-march', effect: { target: b, getTiming: () => ({ delay: -112.5 }) } },
    ];
    Object.defineProperty(doc, 'getAnimations', { configurable: true, value: () => animations });

    const bindings = animationBindings(doc);
    expect(bindings).toHaveLength(2);
    applyFrameTime(bindings, 0);
    expect(a.style.animationPlayState).toBe('paused');
    expect(b.style.animationPlayState).toBe('paused');
    const delayA = Number.parseFloat(a.style.animationDelay);
    const delayB = Number.parseFloat(b.style.animationDelay);
    expect(delayA).toBe(0);
    expect(delayB).toBe(-112.5);

    applyFrameTime(bindings, 250);
    expect(Number.parseFloat(a.style.animationDelay)).toBe(-250);
    expect(Number.parseFloat(b.style.animationDelay)).toBe(-362.5);
    expect(Number.parseFloat(b.style.animationDelay) - Number.parseFloat(a.style.animationDelay)).toBe(-112.5);
  });

  it('writes one delay per animation in order', () => {
    const target = document.createElement('div');
    document.body.append(target);
    applyFrameTime([{ target, names: ['first', 'second'], delays: [10, 20] }], 5);
    expect(target.style.animationDelay).toBe('5ms, 15ms');
    expect(target.style.animationPlayState).toBe('paused');
  });

  it('keeps the rules of the theme that read the style of a box, which the browser writes again', () => {
    const readers = [...themeCss.matchAll(/\[style\*="[^"]*"\]/g)].map(([selector]) => selector);
    const box = document.createElement('div');
    box.setAttribute('style', '--nf:url(#oak-g-0b4f59-1fa3c0-90);--nd:0 5;--nc:round;--sh-soft:#ffffff');
    document.body.append(box);
    const matched = (): string[] => readers.filter((selector) => box.matches(selector));
    expect(matched()).toEqual(readers);
    applyFrameTime([{ target: box, names: ['x'], delays: [0] }], 100);
    expect(box.getAttribute('style')).toContain('--nf: url(');
    expect(matched()).toEqual(readers);
  });
});

describe('frames', () => {
  it('yields the requested frames at the chosen scale, paints white and removes the iframe', async () => {
    const { frame } = installFrame();
    const list: ImageData[] = [];
    for await (const image of frames(SHEET_HTML, { fps: 10, seconds: 0.2 }, { scale: 2, transparent: false })) list.push(image);

    expect(list).toHaveLength(2);
    expect(list[0]?.width).toBe(200);
    expect(list[0]?.height).toBe(100);
    expect(fillRects).toEqual([
      { width: 200, height: 100 },
      { width: 200, height: 100 },
    ]);
    expect(drawCalls).toBe(2);
    expect(imageSources).toHaveLength(2);
    expect(imageSources[0]).toContain('data:image/svg+xml');
    expect(imageSources[0]).not.toContain('fonts.googleapis.com');
    expect(document.body.contains(frame)).toBe(false);
  });

  it('leaves the canvas transparent and clears each frame when asked', async () => {
    installFrame();
    const list: ImageData[] = [];
    for await (const image of frames(SHEET_HTML, { fps: 10, seconds: 0.1 }, { scale: 1, transparent: true })) list.push(image);
    expect(list).toHaveLength(1);
    expect(fillRects).toEqual([]);
    expect(clearCalls).toBe(1);
  });

  it('keeps the pulse delay difference between two elements in every frame', async () => {
    const { doc } = installFrame();
    const a = doc.createElement('div');
    const b = doc.createElement('div');
    const animations = [
      { animationName: 'oak-march', effect: { target: a, getTiming: () => ({ delay: 0 }) } },
      { animationName: 'oak-march', effect: { target: b, getTiming: () => ({ delay: -112.5 }) } },
    ];
    Object.defineProperty(doc, 'getAnimations', { configurable: true, value: () => animations });
    const iterator = frames(SHEET_HTML, { fps: 10, seconds: 0.2 }, { scale: 1, transparent: false });

    await iterator.next();
    expect(a.style.animationDelay).toBe('0ms');
    expect(b.style.animationDelay).toBe('-112.5ms');

    await iterator.next();
    expect(a.style.animationDelay).toBe('-100ms');
    expect(b.style.animationDelay).toBe('-212.5ms');
    expect(Number.parseFloat(b.style.animationDelay) - Number.parseFloat(a.style.animationDelay)).toBe(-112.5);
    await iterator.return(undefined);
  });

  it('ends after the end of what plays one time', async () => {
    const { doc } = installFrame();
    const target = doc.createElement('div');
    Object.defineProperty(doc, 'getAnimations', { configurable: true, value: () => [{ animationName: 'oaks-k0', effect: { target, getTiming: () => ({ delay: 0 }) } }] });
    const delays: string[] = [];
    for await (const image of frames(SHEET_HTML, { fps: 10, seconds: 0.2, once: true }, { scale: 1, transparent: false })) delays.push(image.width > 0 ? target.style.animationDelay : '');
    expect(delays).toEqual(['0ms', '-100ms', '-201ms']);
  });

  it('stops on abort, throws AbortError and removes the iframe', async () => {
    const { frame } = installFrame();
    const abort = new AbortController();
    const iterator = frames(SHEET_HTML, { fps: 10, seconds: 1 }, { scale: 1, transparent: false }, abort.signal);
    const first = await iterator.next();
    expect(first.done).toBe(false);
    abort.abort();
    await expect(iterator.next()).rejects.toMatchObject({ name: 'AbortError' });
    expect(document.body.contains(frame)).toBe(false);
  });

  it('scopes svg selectors in the styles of every frame image', async () => {
    installFrame();
    const html =
      '<!doctype html><html><head><style>svg .er-tone-base{color:var(--blue)} @media (min-width:1px){svg .a, .b{fill:blue}}</style></head><body><div class="oak-sheet">x</div></body></html>';
    const iterator = frames(html, { fps: 10, seconds: 0.1 }, { scale: 1, transparent: false });

    const first = await iterator.next();
    expect(first.done).toBe(false);
    const svg = decodeURIComponent(imageSources[0]!.slice(imageSources[0]!.indexOf(',') + 1));
    expect(svg).toContain(':where(body) svg .er-tone-base');
    expect(svg).toContain(':where(body) svg .a, .b');
    await iterator.return(undefined);
  });

  it('reports a missing sheet and an empty sheet in the interface language', async () => {
    installFrame();
    await expect(frames('<html><head></head><body></body></html>', { fps: 10, seconds: 0.1 }, { scale: 1, transparent: false }).next()).rejects.toThrow('La hoja no tiene .oak-sheet.');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 0));
    await expect(frames(SHEET_HTML, { fps: 10, seconds: 0.1 }, { scale: 1, transparent: false }).next()).rejects.toThrow('La hoja no tiene tamaño.');
    document.documentElement.lang = 'en';
    try {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 0));
      await expect(frames(SHEET_HTML, { fps: 10, seconds: 0.1 }, { scale: 1, transparent: false }).next()).rejects.toThrow('The sheet has no size.');
    } finally {
      document.documentElement.lang = '';
    }
  });
});
