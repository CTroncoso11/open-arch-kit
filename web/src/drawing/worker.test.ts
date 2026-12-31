import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { langFrom, uiLang } from 'oak-format/engine/i18n/lang.js';
import type { FromWorker, Job, JobOutcome, ToWorker } from './protocol';

const mocks = vi.hoisted(() => ({
  setDataBase: vi.fn<(base: string) => void>(),
  runJob: vi.fn<(job: Job) => Promise<JobOutcome>>(),
  watchEngineLoading: vi.fn<(watch: (loading: boolean) => void) => void>(),
}));

vi.mock('./platform', () => ({ setDataBase: mocks.setDataBase }));
vi.mock('./elk-engine', () => ({ watchEngineLoading: mocks.watchEngineLoading }));
vi.mock('./run-job', () => ({ runJob: mocks.runJob }));

import { startWorker, type WorkerScope } from './worker';

interface FakeScope extends WorkerScope {
  sent: FromWorker[];
  dispatch(message: ToWorker): void;
}

function fakeScope(): FakeScope {
  let handler: ((event: MessageEvent<ToWorker>) => void) | null = null;
  const sent: FromWorker[] = [];
  return {
    get onmessage() {
      return handler;
    },
    set onmessage(next) {
      handler = next;
    },
    postMessage(message) {
      sent.push(message);
    },
    sent,
    dispatch(message) {
      handler?.(new MessageEvent('message', { data: message }));
    },
  };
}

describe('drawing worker', () => {
  beforeEach(() => {
    mocks.setDataBase.mockClear();
    mocks.runJob.mockReset();
    langFrom(() => 'es');
  });

  afterEach(() => {
    langFrom(() => 'es');
  });

  it('sets the interface language and data base and answers ready on init', () => {
    const scope = fakeScope();
    startWorker(scope);
    scope.dispatch({ type: 'init', lang: 'en', data: '/data/abc' });
    expect(mocks.setDataBase).toHaveBeenCalledWith('/data/abc');
    expect(uiLang()).toBe('en');
    expect(scope.sent).toEqual([{ type: 'ready' }]);
  });

  it('answers a missing outcome without a failure payload', async () => {
    mocks.runJob.mockResolvedValueOnce({ type: 'missing' });
    const scope = fakeScope();
    startWorker(scope);
    scope.dispatch({ type: 'job', id: 3, job: { kind: 'convert', text: '{}', to: 'oak' } });
    await vi.waitFor(() => {
      expect(scope.sent).toEqual([{ type: 'missing', id: 3 }]);
    });
  });

  it('answers a held drawing with why and with what is said of its text', async () => {
    mocks.runJob.mockResolvedValueOnce({ type: 'big', message: 'Too big.', problems: [] });
    const scope = fakeScope();
    startWorker(scope);
    scope.dispatch({ type: 'job', id: 4, job: { kind: 'preview', file: 'a.json', text: '{}', fileRefs: 'refuse', holdsBig: true } });
    await vi.waitFor(() => {
      expect(scope.sent).toEqual([{ type: 'big', id: 4, message: 'Too big.', problems: [] }]);
    });
  });

  it('tells when the layout engine is on its way', () => {
    let watch: (loading: boolean) => void = () => undefined;
    mocks.watchEngineLoading.mockImplementationOnce((watcher) => {
      watch = watcher;
    });
    const scope = fakeScope();
    startWorker(scope);
    watch(true);
    watch(false);
    expect(scope.sent).toEqual([
      { type: 'engine', loading: true },
      { type: 'engine', loading: false },
    ]);
  });

  it('answers each job with its id, one at a time', async () => {
    let finish: (outcome: JobOutcome) => void = () => undefined;
    const pending = new Promise<JobOutcome>((resolve) => {
      finish = resolve;
    });
    const done: Extract<JobOutcome, { type: 'done' }> = {
      type: 'done',
      result: { kind: 'convert', text: 'flow', losses: [], from: 'json' },
    };
    mocks.runJob.mockImplementationOnce(() => pending);
    mocks.runJob.mockResolvedValueOnce({ type: 'offline' });

    const scope = fakeScope();
    startWorker(scope);
    const job: Job = { kind: 'convert', text: '{}', to: 'oak' };
    scope.dispatch({ type: 'job', id: 1, job });
    scope.dispatch({ type: 'job', id: 2, job });
    await Promise.resolve();
    expect(mocks.runJob).toHaveBeenCalledTimes(1);
    finish(done);
    await vi.waitFor(() => {
      expect(scope.sent).toEqual([
        { type: 'done', id: 1, result: done.result },
        { type: 'offline', id: 2 },
      ]);
    });
  });
});
