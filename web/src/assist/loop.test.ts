// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, ChatRequest, ToolCall } from '../../../src/assist/chat.ts';
import type { Drawing } from '../drawing/client';
import { runJob } from '../drawing/run-job';
import type { Job, JobResult } from '../drawing/protocol';
import { setupDom } from '../test/setup-dom';
import { DEFAULT_SETTINGS, useAssist } from '../store/assist';
import { useDoc } from '../store/doc';

const chat = vi.hoisted(() => vi.fn<Chat>());
const worker = vi.hoisted(() => ({ preview: vi.fn<Drawing['preview']>(), validate: vi.fn<Drawing['validate']>(), start: () => undefined }));
vi.mock('./transport', () => ({ chatOf: () => chat }));
vi.mock('../drawing/index', () => ({ drawing: worker, afterFirstPaint: () => undefined }));

setupDom();

async function done<K extends JobResult['kind']>(job: Extract<Job, { kind: K }>): Promise<Extract<JobResult, { kind: K }>> {
  const outcome = await runJob(job);
  if (outcome.type !== 'done' || outcome.result.kind !== job.kind) throw new Error(outcome.type);
  return outcome.result as Extract<JobResult, { kind: K }>;
}

const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const BEFORE = '# la entrada\nsequence\nparticipant a "A"\nparticipant b "B"\n\na -> b: "hola"\n';

/** A model that makes these calls, one in each turn, and then says `answer`. */
function script(calls: readonly Omit<ToolCall, 'id'>[], answer: string): ChatRequest[] {
  const asked: ChatRequest[] = [];
  chat.mockImplementation(async (request) => {
    asked.push(request);
    const call = calls[asked.length - 1];
    return call
      ? { turn: { role: 'assistant', text: '', calls: [{ ...call, id: `c${asked.length}` }] }, stop: 'tools', usage }
      : { turn: { role: 'assistant', text: answer, calls: [] }, stop: 'end', usage };
  });
  return asked;
}

beforeEach(() => {
  sessionStorage.clear();
  useAssist.setState({ history: [], settings: DEFAULT_SETTINGS, keys: { anthropic: 'k' } });
  useDoc.setState({ file: 'd.oak', text: BEFORE, saved: BEFORE, past: [], future: [], autosave: false });
  worker.validate.mockImplementation(async (text, format) => (await done({ kind: 'validate', text, format })).errors);
  worker.preview.mockImplementation(async (file, text, page) => done({ kind: 'preview', file, text, ...(page ? { page } : {}), still: true, fileRefs: 'refuse' }));
});

it('changes a copy with the things of the browser, puts right what was wrong, and the person applies it', async () => {
  const asked = script(
    [
      { name: 'edit_text', input: { edits: [{ old_text: 'a -> b: "hola"', new_text: 'a -> b: "hola"\nb -> c: "sigue"' }] } },
      { name: 'edit_text', input: { edits: [{ old_text: 'participant b "B"', new_text: 'participant b "B"\nparticipant c "C"' }] } },
    ],
    'Agregué un tercero.',
  );
  await useAssist.getState().ask('agrega un tercero');
  const [entry] = useAssist.getState().history;
  expect(entry).toMatchObject({ status: 'ready', error: undefined, said: 'Agregué un tercero.', result: { end: 'done', changed: true, errors: [] }, usage: { input: 3, output: 3 } });
  expect(entry?.steps.map(({ kind, state }) => [kind, state])).toEqual([['change', 'done'], ['change', 'done']]);
  expect(JSON.stringify(asked[1]?.turns.at(-1))).toMatch(/problem/);
  expect(useDoc.getState().text).toBe(BEFORE);
  expect(await useAssist.getState().apply(entry?.id ?? 0)).toBe(true);
  expect(useDoc.getState().text).toBe('# la entrada\nsequence\nparticipant a "A"\nparticipant b "B"\nparticipant c "C"\n\na -> b: "hola"\nb -> c: "sigue"\n');
});
