// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyTextLater } from './clipboard';

class FakeClipboardItem {
  constructor(readonly data: Record<string, Promise<Blob>>) {}
}

type Write = (items: readonly FakeClipboardItem[]) => Promise<void>;

function secureClipboard(write: Write, writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText } });
}

function laterText(): { promise: Promise<string>; resolve: (text: string) => void; reject: (reason: Error) => void } {
  let resolve: (text: string) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<string>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('copyTextLater', () => {
  it('asks the clipboard for the text in the same tick as the click', async () => {
    const write = vi.fn(async (_items: readonly FakeClipboardItem[]) => undefined);
    const writeText = vi.fn(async (_text: string) => undefined);
    secureClipboard(write, writeText);
    const text = laterText();

    const run = copyTextLater(text.promise);
    expect(write).toHaveBeenCalledTimes(1);
    const item = write.mock.calls[0]?.[0]?.[0];
    if (!(item instanceof FakeClipboardItem)) throw new Error('Falta el ClipboardItem');
    const blob = item.data['text/plain'];
    if (!blob) throw new Error('Falta el texto del ClipboardItem');
    text.resolve('hola "uno"');
    await run;
    expect(await (await blob).text()).toBe('hola "uno"');
    expect((await blob).type).toBe('text/plain');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to copyText when the clipboard refusal comes after the text arrived', async () => {
    const write = vi.fn(async (_items: readonly FakeClipboardItem[]): Promise<void> => {
      throw new Error('Sin permiso');
    });
    const writeText = vi.fn(async (_text: string) => undefined);
    secureClipboard(write, writeText);

    await copyTextLater(Promise.resolve('linea'));

    expect(write).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('linea');
  });

  it('rejects with the reason of the text when the text fails', async () => {
    const reason = new Error('No llegó el link');
    const write = vi.fn(async (_items: readonly FakeClipboardItem[]): Promise<void> => undefined);
    const writeText = vi.fn(async (_text: string) => undefined);
    secureClipboard(write, writeText);

    await expect(copyTextLater(Promise.reject(reason))).rejects.toBe(reason);

    expect(write).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('rejects with the reason of the clipboard when it refuses the text too', async () => {
    const refused = new Error('Sin permiso');
    secureClipboard(
      () => Promise.reject(refused),
      () => Promise.reject(refused),
    );

    await expect(copyTextLater(Promise.resolve('linea'))).rejects.toBe(refused);
  });

  it('leaves no unhandled rejection when the clipboard refuses first and the text fails later', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const reason = new Error('No llegó el link');
    const text = laterText();
    const writeText = vi.fn(async (_text: string) => undefined);
    secureClipboard(() => Promise.reject(new Error('Sin permiso')), writeText);

    const run = copyTextLater(text.promise);
    await Promise.resolve();
    text.reject(reason);
    await expect(run).rejects.toBe(reason);
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('uses the copy command where the async clipboard does not exist', async () => {
    let copied = '';
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        copied = document.querySelector('textarea')?.value ?? '';
        return true;
      },
    });

    await copyTextLater(Promise.resolve('linea'));

    expect(copied).toBe('linea');
    Reflect.deleteProperty(document, 'execCommand');
  });
});
