// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { PreparedPrint } from './print';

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

interface Harness {
  ready: Promise<PreparedPrint>;
  frame: HTMLIFrameElement;
  view: Window;
  doc: Document;
  sheet: HTMLElement;
  print: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  resolveFonts: () => void;
  load: () => void;
}

let preparePrint: typeof import('./print').preparePrint;
let prepared: PreparedPrint[];
const nativeSrcdoc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
const dropNativeLoad = (event: Event): void => {
  if (event.isTrusted) event.stopImmediatePropagation();
};
const savedNavigator = new Map<string, PropertyDescriptor | undefined>();

function overrideNavigator(values: { userAgent: string; platform: string; maxTouchPoints: number }): void {
  for (const key of ['userAgent', 'platform', 'maxTouchPoints'] as const) {
    if (!savedNavigator.has(key)) savedNavigator.set(key, Object.getOwnPropertyDescriptor(navigator, key));
    Object.defineProperty(navigator, key, { configurable: true, value: values[key] });
  }
}

beforeEach(async () => {
  // The tests write the sheet and fire `load` themselves, so the iframe must do neither.
  document.addEventListener('load', dropNativeLoad, true);
  Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', { configurable: true, writable: true, value: '' });
  vi.resetModules();
  preparePrint = (await import('./print')).preparePrint;
  prepared = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('offline');
    }),
  );
});

async function nextFrame(): Promise<HTMLIFrameElement> {
  for (let i = 0; i < 100; i++) {
    const frames = document.querySelectorAll('iframe');
    const frame = frames[frames.length - 1];
    if (frame instanceof HTMLIFrameElement) return frame;
    await Promise.resolve();
  }
  throw new Error('iframe missing');
}

function wire(ready: Promise<PreparedPrint>, frame: HTMLIFrameElement, width = 400, height = 300): Harness {
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (!doc || !view) throw new Error('iframe not ready');
  let resolveFonts = (): void => {};
  const fonts = new Promise<void>((resolve) => {
    resolveFonts = resolve;
  });
  Object.defineProperty(doc, 'fonts', { configurable: true, value: { ready: fonts } });
  const sheet = doc.createElement('div');
  sheet.className = 'oak-sheet';
  sheet.getBoundingClientRect = () => rect(width, height);
  doc.body.append(sheet);
  const print = vi.fn();
  const focus = vi.fn();
  Object.defineProperty(view, 'print', { configurable: true, value: print });
  Object.defineProperty(view, 'focus', { configurable: true, value: focus });
  const load = (): void => {
    frame.dispatchEvent(new Event('load'));
  };
  return { ready, frame, view, doc, sheet, print, focus, resolveFonts, load };
}

async function start(html = '<div class="oak-sheet"></div>', width = 400, height = 300): Promise<Harness> {
  const ready = preparePrint(html);
  const frame = await nextFrame();
  return wire(ready, frame, width, height);
}

async function readyOf(h: Harness): Promise<PreparedPrint> {
  const print = await h.ready;
  prepared.push(print);
  return print;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

afterEach(() => {
  document.removeEventListener('load', dropNativeLoad, true);
  if (nativeSrcdoc) Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', nativeSrcdoc);
  for (const print of prepared) print.dispose();
  prepared = [];
  document.body.innerHTML = '';
  for (const [key, descriptor] of savedNavigator) {
    if (descriptor) Object.defineProperty(navigator, key, descriptor);
    else Reflect.deleteProperty(navigator, key);
  }
  savedNavigator.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('preparePrint', () => {
  it('waits for fonts before creating the iframe, loads once and prints focus then print at once', async () => {
    let releaseFonts = (): void => {};
    const fontsGate = new Promise<void>((resolve) => {
      releaseFonts = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await fontsGate;
        return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'font/woff2' } });
      }),
    );

    const ready = preparePrint('<!doctype html><html><head></head><body><div class="oak-sheet"></div></body></html>');
    await flush();
    expect(document.querySelector('iframe')).toBeNull();

    releaseFonts();
    const frame = await nextFrame();
    const h = wire(ready, frame);
    expect(frame.srcdoc).toContain('data:font/woff2;base64,AQID');
    let settled = false;
    void h.ready.then(() => {
      settled = true;
    });
    h.load();
    await flush();
    expect(settled).toBe(false);
    expect(h.print).not.toHaveBeenCalled();

    h.resolveFonts();
    const p = await readyOf(h);
    expect(settled).toBe(true);
    expect(h.focus).not.toHaveBeenCalled();
    expect(h.print).not.toHaveBeenCalled();

    const styles = Array.from(h.doc.head.querySelectorAll('style')).map((style) => style.textContent ?? '');
    const pageStyle = styles.find((text) => text.includes('@page')) ?? '';
    expect(pageStyle).toMatch(/@page\s*\{[^}]*size:\s*400px\s+301px/);
    expect(pageStyle).toMatch(/margin:\s*0/);

    const order: string[] = [];
    h.focus.mockImplementation(() => {
      order.push('focus');
    });
    h.print.mockImplementation(() => {
      order.push('print');
    });
    p.print();
    expect(order).toEqual(['focus', 'print']);
    expect(h.focus).toHaveBeenCalledTimes(1);
    expect(h.print).toHaveBeenCalledTimes(1);
  });

  it('keeps the iframe when afterprint or focus fires while the print panel is open', async () => {
    const h = await start();
    h.load();
    await flush();
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(h.frame.isConnected).toBe(true);

    h.resolveFonts();
    const p = await readyOf(h);
    p.print();
    expect(h.print).toHaveBeenCalledTimes(1);

    h.view.dispatchEvent(new Event('afterprint'));
    window.dispatchEvent(new Event('afterprint'));
    window.dispatchEvent(new Event('focus'));
    await flush();

    expect(h.frame.isConnected).toBe(true);
    expect(document.querySelector('iframe')).toBe(h.frame);
    expect(h.print).toHaveBeenCalledTimes(1);

    p.dispose();
    expect(h.frame.isConnected).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('removes the iframe on dispose', async () => {
    const h = await start();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    expect(h.frame.isConnected).toBe(true);

    p.dispose();
    expect(h.frame.isConnected).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();

    p.dispose();
    p.print();
    expect(h.focus).not.toHaveBeenCalled();
    expect(h.print).not.toHaveBeenCalled();
  });

  it('removes the previous iframe when the next preparePrint starts', async () => {
    const first = await start();
    first.load();
    await flush();
    first.resolveFonts();
    const firstPrint = await readyOf(first);
    firstPrint.print();
    expect(first.frame.isConnected).toBe(true);

    const secondReady = preparePrint('<div class="oak-sheet"></div>');
    expect(first.frame.isConnected).toBe(false);
    const secondFrame = await nextFrame();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    const second = wire(secondReady, secondFrame);

    second.load();
    await flush();
    second.resolveFonts();
    const secondPrint = await readyOf(second);
    secondPrint.print();
    expect(second.print).toHaveBeenCalledTimes(1);
    expect(second.frame.isConnected).toBe(true);
  });

  it('removes the iframe ten minutes after print, not after prepare', async () => {
    vi.useFakeTimers();
    const h = await start();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);

    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(h.frame.isConnected).toBe(true);

    p.print();
    await vi.advanceTimersByTimeAsync(9 * 60 * 1000);
    expect(h.frame.isConnected).toBe(true);

    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(h.frame.isConnected).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('prints with the system font when the fonts cannot be loaded', async () => {
    const html =
      '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato"></head><body><div class="oak-sheet"></div></body></html>';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    const h = await start(html);
    await flush();

    expect(h.frame.srcdoc).not.toContain('fonts.googleapis.com');
    expect(h.frame.srcdoc).not.toContain('data:font/woff2');
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    expect(h.print).not.toHaveBeenCalled();
    p.print();
    expect(h.focus).toHaveBeenCalledTimes(1);
    expect(h.print).toHaveBeenCalledTimes(1);
  });

  it('cleans Google Fonts links and embeds the sheet fonts', async () => {
    const html =
      '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato"></head><body><div class="oak-sheet"></div></body></html>';
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'font/woff2' } }));
    vi.stubGlobal('fetch', fetchMock);

    const h = await start(html);
    await vi.waitFor(() => {
      expect(h.frame.srcdoc).not.toContain('fonts.googleapis.com');
      expect(h.frame.srcdoc).toContain('data:font/woff2;base64,AQID');
    });

    expect(fetchMock).toHaveBeenCalled();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    p.print();
    expect(h.focus).toHaveBeenCalledTimes(1);
    expect(h.print).toHaveBeenCalledTimes(1);
  });

  it('removes the iframe when printing throws', async () => {
    const h = await start();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    h.print.mockImplementation(() => {
      throw new Error('print failed');
    });

    expect(() => p.print()).toThrow('print failed');
    expect(h.focus).toHaveBeenCalledTimes(1);
    expect(h.frame.isConnected).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it.each([
    ['iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', platform: 'iPhone', maxTouchPoints: 5 }],
    ['iPadOS', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }],
  ] as const)('on %s prints in a new top-level window with the embedded sheet', async (_name, nav) => {
    overrideNavigator(nav);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'font/woff2' } })));
    const h = await start('<!doctype html><html><head></head><body><div class="oak-sheet"></div></body></html>');
    expect(h.frame.srcdoc).toContain('data:font/woff2;base64,AQID');
    h.doc.head.innerHTML = /<head>([\s\S]*)<\/head>/.exec(h.frame.srcdoc)?.[1] ?? '';
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);

    const popupFrame = document.createElement('iframe');
    document.body.append(popupFrame);
    const popup = popupFrame.contentWindow;
    if (!popup) throw new Error('popup missing');
    const focus = vi.fn();
    const print = vi.fn();
    Object.defineProperty(popup, 'focus', { configurable: true, value: focus });
    Object.defineProperty(popup, 'print', { configurable: true, value: print });
    const order: string[] = [];
    focus.mockImplementation(() => {
      order.push('focus');
    });
    print.mockImplementation(() => {
      order.push('print');
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(popup);

    p.print();

    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]?.[0]).toBe('');
    expect(h.print).not.toHaveBeenCalled();
    const written = popup.document.documentElement.innerHTML;
    expect(written).toContain('data:font/woff2;base64,AQID');
    expect(written).toMatch(/@page\s*\{[^}]*size:\s*400px\s+301px/);
    expect(written).toContain('oak-sheet');
    expect(order).toEqual(['focus', 'print']);
  });

  it('tells the person when the iOS print window is blocked', async () => {
    overrideNavigator({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', platform: 'iPhone', maxTouchPoints: 5 });
    const h = await start();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    expect(() => p.print()).toThrow(panelTexts().export.printBlocked);
    expect(open).toHaveBeenCalledTimes(1);
    expect(h.print).not.toHaveBeenCalled();
  });

  it('keeps the hidden iframe on a Mac that is not a touch device', async () => {
    overrideNavigator({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 });
    const h = await start();
    h.load();
    await flush();
    h.resolveFonts();
    const p = await readyOf(h);
    const open = vi.spyOn(window, 'open');

    p.print();

    expect(open).not.toHaveBeenCalled();
    expect(h.print).toHaveBeenCalledTimes(1);
  });

  it('rejects an aborted preparation before creating the iframe', async () => {
    let releaseFonts = (): void => {};
    const fontsGate = new Promise<void>((resolve) => {
      releaseFonts = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await fontsGate;
        return new Response(new Uint8Array([1]), { headers: { 'content-type': 'font/woff2' } });
      }),
    );
    const abort = new AbortController();
    const ready = preparePrint('<div class="oak-sheet"></div>', abort.signal);

    abort.abort();
    await expect(ready).rejects.toMatchObject({ name: 'AbortError' });
    releaseFonts();
    await flush();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('removes the iframe when the preparation is aborted while loading', async () => {
    const abort = new AbortController();
    const ready = preparePrint('<div class="oak-sheet"></div>', abort.signal);
    const frame = await nextFrame();
    abort.abort();
    await expect(ready).rejects.toMatchObject({ name: 'AbortError' });
    expect(frame.isConnected).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
  });
});
