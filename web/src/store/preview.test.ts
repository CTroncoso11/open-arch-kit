// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NETWORK_ERROR } from '../api/errors';
import type { PreviewMeta } from '../api/schemas';
import type { Problem } from 'oak-format/engine/analysis/types.js';

type DocModule = typeof import('./doc');
type PreviewModule = typeof import('./preview');
type PreviewResult = { html: string; meta: PreviewMeta | undefined; problems?: Problem[]; isPartial?: true };
type Reply = () => PreviewResult | Promise<PreviewResult>;

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<PreviewResult>>(),
);

vi.mock('../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

let useDoc: DocModule['useDoc'];
let usePreview: PreviewModule['usePreview'];
let replies: Reply[];

const posted = (): unknown[] => previewMock.mock.calls.map(([file, text, page]) => ({ file, text, ...(page ? { page } : {}) }));

function deferred(): { reply: Reply; resolve: (res: PreviewResult) => void } {
  let resolve: (res: PreviewResult) => void = () => undefined;
  const promise = new Promise<PreviewResult>((r) => {
    resolve = r;
  });
  return { reply: () => promise, resolve };
}

beforeEach(async () => {
  localStorage.clear();
  replies = [];
  previewMock.mockReset();
  previewMock.mockImplementation(async () => {
    const next = replies.shift();
    return { problems: [], ...(next ? await next() : { html: '<svg/>', meta: undefined }) };
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.resetModules();
  ({ useDoc } = await import('./doc'));
  ({ usePreview } = await import('./preview'));
  useDoc.setState({ autosave: false });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('usePreview', () => {
  it('draws another text in the place of the document, and the document again', async () => {
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(0);
    const { problems } = usePreview.getState();
    usePreview.getState().drawInstead({ text: '{"v":9}', page: 'p2' });
    await vi.advanceTimersByTimeAsync(0);
    expect(posted().at(-1)).toEqual({ file: 'a.json', text: '{"v":9}', page: 'p2' });
    // Nothing may be measured in it to write it in the document.
    expect(usePreview.getState()).toMatchObject({ isInstead: true, source: undefined, page: 'p2' });
    expect(usePreview.getState().problems).toBe(problems);
    usePreview.getState().drawInstead(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(posted().at(-1)).toEqual({ file: 'a.json', text: '{"v":1}' });
    expect(usePreview.getState()).toMatchObject({ isInstead: false, source: '{"v":1}' });
  });

  it('forgets the other text when another file opens', async () => {
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    usePreview.getState().drawInstead({ text: '{"v":9}', page: undefined });
    useDoc.setState({ file: 'b.json', text: '{"v":2}' });
    await vi.advanceTimersByTimeAsync(100);
    expect(usePreview.getState().instead).toBeUndefined();
    expect(posted().at(-1)).toEqual({ file: 'b.json', text: '{"v":2}' });
  });

  it('draws the first change at once and folds the changes of the next 60ms into one call', async () => {
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(previewMock).toHaveBeenCalledTimes(1);
    expect(posted()[0]).toEqual({ file: 'a.json', text: '{"v":1}' });
    useDoc.setState({ text: '{"v":2}' });
    useDoc.setState({ text: '{"v":3}' });
    await vi.advanceTimersByTimeAsync(59);
    expect(previewMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(posted()).toEqual([
      { file: 'a.json', text: '{"v":1}' },
      { file: 'a.json', text: '{"v":3}' },
    ]);
    await vi.advanceTimersByTimeAsync(1000);
    useDoc.setState({ text: '{"v":4}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(previewMock).toHaveBeenCalledTimes(3);
  });

  it('makes at most two drawings for 20 changes from another person within 60ms', async () => {
    useDoc.setState({ file: 'a.json', text: '{"v":0}' });
    await vi.advanceTimersByTimeAsync(0);
    previewMock.mockClear();
    for (let i = 1; i <= 20; i++) {
      useDoc.setState({ text: `{"v":${i}}` });
      await vi.advanceTimersByTimeAsync(3);
    }
    expect(previewMock.mock.calls.length).toBeGreaterThan(0);
    expect(previewMock.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('waits for the source of a file being opened instead of drawing the old text under its name', async () => {
    useDoc.setState({ file: 'a.json', text: '', loading: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(previewMock).not.toHaveBeenCalled();
    useDoc.setState({ loading: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(posted()).toEqual([{ file: 'a.json', text: '' }]);
  });

  it('a file opened while a drawing runs cancels it and draws the new file at once', async () => {
    const first = deferred();
    replies.push(first.reply);
    useDoc.setState({ file: 'a.json', text: '{}' });
    await vi.advanceTimersByTimeAsync(0);
    const signal = previewMock.mock.calls[0]?.[3];
    useDoc.setState({ file: 'b.json', text: '{"b":1}' });
    expect(signal?.aborted).toBe(true);
    first.resolve({ html: '<svg>a</svg>', meta: undefined });
    await vi.advanceTimersByTimeAsync(0);
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(posted()[1]).toEqual({ file: 'b.json', text: '{"b":1}' });
  });

  it('stores html, meta and bumps the revision on success', async () => {
    const meta = { kind: 'flow', nodes: 2, edges: 1, width: 300, height: 200 } as const;
    replies.push(() => ({ html: '<svg>1</svg>', meta }));
    usePreview.setState({ diagnostics: [{ line: 1, col: 1, endCol: 2, message: 'viejo', path: '' }], error: 'viejo' });
    useDoc.setState({ file: 'a.json', text: '{}' });
    await vi.advanceTimersByTimeAsync(60);
    expect(usePreview.getState()).toMatchObject({
      html: '<svg>1</svg>',
      file: 'a.json',
      meta,
      diagnostics: [],
      error: undefined,
      revision: 1,
      busy: false,
    });
  });

  it('stores diagnostics and the error message on 422 and keeps the last html', async () => {
    const { ApiError } = await import('../api/client');
    const diag = { line: 4, col: 3, endCol: 9, message: 'nodo duplicado', path: 'nodes.1.id' };
    replies.push(() => ({ html: '<svg>ok</svg>', meta: undefined }));
    replies.push(() => Promise.reject(new ApiError(422, 'Documento inválido', [diag])));
    useDoc.setState({ file: 'a.json', text: '{"ok":1}' });
    await vi.advanceTimersByTimeAsync(60);
    useDoc.setState({ text: '{"bad":1}' });
    await vi.advanceTimersByTimeAsync(60);
    expect(usePreview.getState()).toMatchObject({
      html: '<svg>ok</svg>',
      diagnostics: [diag],
      error: 'Documento inválido',
      revision: 1,
      busy: false,
    });
  });

  describe('with the problems of the text', () => {
    const ERROR: Problem = { line: 4, col: 3, endCol: 9, message: 'nodo duplicado', path: 'nodes.1.id', fixes: [{ kind: 'use', word: 'b', edits: [{ from: 1, to: 2, insert: 'b' }] }] };
    const NOTICE: Problem = { ...ERROR, line: 1, message: 'aviso', isNotice: true };
    const draw = async (text: string, reply: Reply): Promise<ReturnType<typeof usePreview.getState>> => {
      replies.push(reply);
      useDoc.setState({ file: 'a.json', text });
      await vi.advanceTimersByTimeAsync(60);
      return usePreview.getState();
    };
    const whole: Reply = () => ({ html: '<svg>whole</svg>', meta: undefined, problems: [NOTICE] });
    const partial: Reply = () => ({ html: '<svg>partial</svg>', meta: undefined, problems: [NOTICE, ERROR], isPartial: true });
    const none: Reply = async () => {
      const { TextError } = await import('../drawing/client');
      throw new TextError({ status: 422, error: 'mal' }, [NOTICE, ERROR]);
    };

    it('keeps the notices of a whole drawing apart from the errors', async () => {
      expect(await draw('1', whole)).toMatchObject({ source: '1', analyzed: '1', problems: [NOTICE], diagnostics: [], isPartial: false, error: undefined });
    });

    it('shows a partial drawing without calling it the drawing of the text', async () => {
      await draw('1', whole);
      expect(await draw('2', partial)).toMatchObject({ html: '<svg>partial</svg>', source: undefined, analyzed: '2', problems: [NOTICE, ERROR], diagnostics: [ERROR], isPartial: true, error: undefined, revision: 2 });
      expect(await draw('3', whole)).toMatchObject({ source: '3', diagnostics: [], isPartial: false });
    });

    it('keeps the last drawing, whole or partial, when there is none', async () => {
      await draw('1', whole);
      expect(await draw('2', none)).toMatchObject({ html: '<svg>whole</svg>', source: '1', analyzed: '2', problems: [NOTICE, ERROR], diagnostics: [ERROR], isPartial: false, error: 'mal', revision: 1 });
      await draw('3', partial);
      expect(await draw('4', none)).toMatchObject({ html: '<svg>partial</svg>', source: undefined, isPartial: true, error: 'mal' });
    });

    it('forgets the problems with the errors that another part of the editor empties or writes', async () => {
      await draw('1', partial);
      usePreview.setState({ html: undefined, diagnostics: [] });
      expect(usePreview.getState()).toMatchObject({ problems: [], analyzed: undefined, isPartial: false });
      const { line, col, endCol, message, path } = ERROR;
      usePreview.setState({ diagnostics: [{ line, col, endCol, message, path }] });
      expect(usePreview.getState().problems).toEqual([{ ...ERROR, fixes: [] }]);
    });
  });

  it('re-requests once after an in-flight request finishes', async () => {
    const first = deferred();
    replies.push(first.reply);
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(60);
    expect(usePreview.getState().busy).toBe(true);
    useDoc.setState({ text: '{"v":2}' });
    useDoc.setState({ text: '{"v":3}' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(previewMock).toHaveBeenCalledTimes(1);
    first.resolve({ html: '<svg>1</svg>', meta: undefined });
    await vi.advanceTimersByTimeAsync(60);
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(posted()[1]).toEqual({ file: 'a.json', text: '{"v":3}' });
    expect(usePreview.getState()).toMatchObject({ html: '<svg/>', revision: 2 });
  });

  it('keeps the text each drawing was made from, and draws at once, skipping the wait, when asked to hurry', async () => {
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState().source).toBe('{"v":1}');
    useDoc.setState({ text: '{"v":2}' });
    usePreview.getState().request(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(usePreview.getState().source).toBe('{"v":2}');
    useDoc.setState({ text: '{"v":3}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(previewMock).toHaveBeenCalledTimes(2);
  });

  it('drops a result when the open file changed meanwhile', async () => {
    const first = deferred();
    replies.push(first.reply);
    useDoc.setState({ file: 'a.json', text: '{}' });
    await vi.advanceTimersByTimeAsync(60);
    useDoc.setState({ file: 'b.json' });
    first.resolve({ html: '<svg>a</svg>', meta: undefined });
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState().html).not.toBe('<svg>a</svg>');
    expect(usePreview.getState().file).toBe('b.json');
  });

  it('what was wrong in a file is not said of the next one', () => {
    useDoc.setState({ file: 'a.json', loading: true });
    usePreview.setState({ diagnostics: [{ line: 4, col: 3, endCol: 9, message: 'nodo duplicado', path: '' }] });
    expect(usePreview.getState().problems).toHaveLength(1);
    useDoc.setState({ file: 'b.json' });
    expect(usePreview.getState()).toMatchObject({ problems: [], diagnostics: [] });
  });

  it('does not ask for a drawing without an open file', async () => {
    usePreview.getState().request();
    await vi.advanceTimersByTimeAsync(500);
    expect(previewMock).not.toHaveBeenCalled();
  });

  it('ignores an AbortError from a replaced drawing job and keeps what was shown', async () => {
    const diag = { line: 4, col: 3, endCol: 9, message: 'nodo duplicado', path: 'nodes.1.id' };
    useDoc.setState({ file: 'a.json', loading: true });
    usePreview.setState({ error: undefined, diagnostics: [diag], errorReason: undefined });
    replies.push(() => Promise.reject(new DOMException('The operation was aborted.', 'AbortError')));
    useDoc.setState({ text: '{"v":1}', loading: false });
    await vi.advanceTimersByTimeAsync(60);
    expect(usePreview.getState()).toMatchObject({ error: undefined, errorReason: undefined });
    expect(usePreview.getState().diagnostics).toEqual([diag]);
  });

  it('ignores a failure of a drawing whose signal was aborted', async () => {
    let rejectRun: (reason: unknown) => void = () => undefined;
    replies.push(
      () =>
        new Promise<PreviewResult>((_resolve, reject) => {
          rejectRun = reject;
        }),
    );
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(60);
    const signal = previewMock.mock.calls[0]?.[3];
    if (!signal) throw new Error('No signal');
    Object.defineProperty(signal, 'aborted', { value: true });
    rejectRun(new Error('stale failure'));
    await vi.advanceTimersByTimeAsync(0);
    expect(usePreview.getState().error).toBeUndefined();
  });

  it('says the drawing waits for the server when it cannot be reached, and draws again when the connection is back', async () => {
    const { useWorkspace } = await import('./workspace');
    const { PREVIEW_OFFLINE } = await import('./preview');
    useWorkspace.setState({ online: false });
    replies.push(() => Promise.reject(new Error(NETWORK_ERROR)));
    useDoc.setState({ file: 'a.json', text: '{"v":1}' });
    await vi.advanceTimersByTimeAsync(60);
    expect(usePreview.getState().error).toBe(PREVIEW_OFFLINE);

    useWorkspace.setState({ online: true });
    await vi.advanceTimersByTimeAsync(60);
    expect(previewMock).toHaveBeenCalledTimes(2);
    expect(usePreview.getState().error).toBeUndefined();
  });

  describe('when a file of the drawing is lost and the server is still there', () => {
    const lost: Reply = () => Promise.reject(new Error(NETWORK_ERROR));

    beforeEach(async () => {
      const { useWorkspace } = await import('./workspace');
      useWorkspace.setState({ online: true });
    });

    it('draws without an edit, and waits longer after each failure', async () => {
      replies.push(lost, lost, lost);
      useDoc.setState({ file: 'a.json', text: '{"v":1}' });
      await vi.advanceTimersByTimeAsync(0);
      expect(usePreview.getState().errorReason).toBe('offline');
      for (const [calls, wait] of [[2, 2_000], [3, 5_000], [4, 15_000]] as const) {
        await vi.advanceTimersByTimeAsync(wait - 1);
        expect(previewMock).toHaveBeenCalledTimes(calls - 1);
        await vi.advanceTimersByTimeAsync(1);
        expect(previewMock).toHaveBeenCalledTimes(calls);
      }
      expect(usePreview.getState()).toMatchObject({ html: '<svg/>', error: undefined, errorReason: undefined });
      await vi.advanceTimersByTimeAsync(300_000);
      expect(previewMock).toHaveBeenCalledTimes(4);
    });

    it('does not draw twice when an edit comes before the next try, and starts again with a short wait', async () => {
      replies.push(lost, lost, () => ({ html: '<svg/>', meta: undefined }), lost);
      useDoc.setState({ file: 'a.json', text: '{"v":1}' });
      await vi.advanceTimersByTimeAsync(2_000);
      useDoc.setState({ text: '{"v":2}' });
      await vi.advanceTimersByTimeAsync(300_000);
      expect(previewMock).toHaveBeenCalledTimes(3);
      useDoc.setState({ text: '{"v":3}' });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(previewMock).toHaveBeenCalledTimes(5);
      expect(usePreview.getState().source).toBe('{"v":3}');
    });

    it('leaves a server error to the person', async () => {
      const { ApiError } = await import('../api/client');
      replies.push(() => Promise.reject(new ApiError(500, '500 Internal Server Error', [])));
      useDoc.setState({ file: 'a.json', text: '{"v":1}' });
      await vi.advanceTimersByTimeAsync(300_000);
      expect(previewMock).toHaveBeenCalledTimes(1);
      expect(usePreview.getState()).toMatchObject({ error: '500 Internal Server Error', errorReason: 'server' });
      usePreview.getState().retry();
      await vi.advanceTimersByTimeAsync(0);
      expect(usePreview.getState()).toMatchObject({ html: '<svg/>', error: undefined, errorReason: undefined });
    });
  });
});
