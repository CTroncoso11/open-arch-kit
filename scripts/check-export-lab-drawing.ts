import type { Drawing } from '../web/src/drawing/client';
import type { Job } from '../web/src/drawing/protocol';

type SheetRequest = Omit<Extract<Job, { kind: 'sheet' }>, 'kind' | 'fileRefs'>;

let sheetHtml = '';
let lastRequest: SheetRequest | undefined;

export function setLabSheetHtml(html: string): void {
  sheetHtml = html;
  lastRequest = undefined;
}

export function lastSheetRequest(): SheetRequest | undefined {
  return lastRequest;
}

function unsupported<T>(): Promise<T> {
  return Promise.reject(new Error('the export lab only calls drawing.sheet'));
}

export const drawing: Drawing = {
  preview: () => unsupported(),
  convert: () => unsupported(),
  sheet: async (request, signal) => {
    if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    lastRequest = request;
    return { kind: 'sheet', html: sheetHtml, svg: '', name: 'sheet', loopMs: 0 };
  },
  validate: () => unsupported(),
  start: () => {},
};
