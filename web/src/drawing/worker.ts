import { failureOf } from 'oak-format/engine/failure.js';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { watchEngineLoading } from './elk-engine';
import { setDataBase } from './platform';
import type { FromWorker, JobOutcome, ToWorker } from './protocol';
import { runJob } from './run-job';

export interface WorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker): void;
}

function answerOf(id: number, outcome: JobOutcome): FromWorker {
  switch (outcome.type) {
    case 'done':
      return { type: 'done', id, result: outcome.result };
    case 'failed':
    case 'big':
      return { ...outcome, id };
    case 'missing':
    case 'unsupported':
    case 'offline':
      return { type: outcome.type, id };
  }
}

/** Receives init and jobs in order and answers each job once, one at a time. */
export function startWorker(scope: WorkerScope): void {
  let chain: Promise<void> = Promise.resolve();
  watchEngineLoading((loading) => scope.postMessage({ type: 'engine', loading }));
  scope.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'init') {
      const { lang, data } = message;
      setDataBase(data);
      langFrom(() => lang);
      scope.postMessage({ type: 'ready' });
      return;
    }
    const { id, job } = message;
    chain = chain.then(async () => {
      let outcome: JobOutcome;
      try {
        outcome = await runJob(job);
      } catch (err) {
        outcome = { type: 'failed', failure: failureOf(err) };
      }
      scope.postMessage(answerOf(id, outcome));
    });
  };
}

const scope = globalThis as typeof globalThis & WorkerScope;
startWorker(scope);
