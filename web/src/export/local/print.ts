import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { fontFaceCss } from './fonts';
import { flattenPrintGrey } from './print-grey';
import { cleanSheetHtml } from './sheet-image';

const FRAME_STYLE = 'position:fixed;left:-10000px;top:0;width:1600px;height:1000px;border:0;opacity:0;pointer-events:none';
const PRINT_TIMEOUT_MS = 10 * 60 * 1000;

/** A prepared sheet iframe ready to print without waiting. */
export interface PreparedPrint {
  print(): void;
  dispose(): void;
}

let active: PreparedPrint | undefined;
let cancelPreparing: (() => void) | undefined;

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function usesPrintWindow(): boolean {
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function printInWindow(html: string): void {
  const view = window.open('', '_blank');
  if (!view) throw new Error(panelTexts().export.printBlocked);
  const doc = view.document;
  doc.open();
  doc.write(html);
  doc.close();
  view.focus();
  view.print();
}

/** Loads the sheet, its fonts and its page size into a hidden iframe before the click. */
export function preparePrint(html: string, signal?: AbortSignal): Promise<PreparedPrint> {
  cancelPreparing?.();
  active?.dispose();
  active = undefined;
  cancelPreparing = undefined;
  if (signal?.aborted) return Promise.reject(abortError());

  return new Promise<PreparedPrint>((resolve, reject) => {
    let frame: HTMLIFrameElement | undefined;
    let disposed = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onLoad: (() => void) | undefined;
    let loadDone: (() => void) | undefined;
    let onAbort: (() => void) | undefined;
    let view: Window | null = null;
    let finalHtml = '';
    let prepared: PreparedPrint;

    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (frame) {
        if (onLoad) frame.removeEventListener('load', onLoad);
        frame.remove();
      }
      if (onAbort && signal) signal.removeEventListener('abort', onAbort);
      loadDone?.();
      if (active === prepared) active = undefined;
      if (cancelPreparing === cancel) cancelPreparing = undefined;
    };
    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      cleanup();
    };
    const cancel = (): void => {
      if (settled) return;
      settled = true;
      disposed = true;
      cleanup();
      resolve(prepared);
    };
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      disposed = true;
      cleanup();
      reject(error);
    };
    const abort = (): void => {
      fail(abortError());
    };
    prepared = {
      print: () => {
        if (disposed) return;
        if (usesPrintWindow()) {
          printInWindow(finalHtml);
        } else {
          if (!view) return;
          try {
            view.focus();
            view.print();
          } catch (error) {
            dispose();
            throw error;
          }
        }
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(dispose, PRINT_TIMEOUT_MS);
      },
      dispose,
    };
    cancelPreparing = cancel;
    if (signal) {
      onAbort = abort;
      signal.addEventListener('abort', onAbort);
    }

    void (async () => {
      try {
        const css = await fontFaceCss().catch(() => '');
        if (disposed) return;
        const created = document.createElement('iframe');
        frame = created;
        created.setAttribute('aria-hidden', 'true');
        created.tabIndex = -1;
        created.style.cssText = FRAME_STYLE;
        const cleaned = cleanSheetHtml(html, css);
        const loaded = new Promise<void>((resolveLoad) => {
          onLoad = () => resolveLoad();
          loadDone = resolveLoad;
          created.addEventListener('load', onLoad);
        });
        created.srcdoc = cleaned;
        document.body.append(created);
        await loaded;
        loadDone = undefined;
        if (disposed) return;
        const doc = created.contentDocument;
        if (!doc) throw new Error('the sheet iframe has no document');
        const win = created.contentWindow;
        if (!win) throw new Error('the sheet iframe has no window');
        view = win;
        const docFonts = doc.fonts;
        if (docFonts) await docFonts.ready;
        if (disposed) return;
        flattenPrintGrey(doc);
        const sheet = doc.querySelector<HTMLElement>('.oak-sheet');
        if (sheet) {
          const box = sheet.getBoundingClientRect();
          const style = doc.createElement('style');
          style.textContent = `@page { size: ${Math.ceil(box.width)}px ${Math.ceil(box.height) + 1}px; margin: 0 }`;
          doc.head.append(style);
        }
        finalHtml = `<!doctype html>${doc.documentElement.outerHTML}`;
        settled = true;
        if (cancelPreparing === cancel) cancelPreparing = undefined;
        active = prepared;
        resolve(prepared);
      } catch (error) {
        fail(error);
      }
    })();
  });
}
