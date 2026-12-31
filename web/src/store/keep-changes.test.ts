// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { LiveFile } from '../api/schemas';
import { LEAVE_BYTES, useDoc } from './doc';
import { watchLeave } from './leave';
import { useUi } from './ui';
import { switchFile, useWorkspace } from './workspace';
import { FakeEventSource } from '../test/fake-event-source';

const PutSchema = z.object({ file: z.string(), text: z.string(), base: z.string().optional() });
type Put = z.infer<typeof PutSchema> & { keepalive: boolean };

const flow = (title: string): string => JSON.stringify({ type: 'flow', title, nodes: [], edges: [] });
const listed = (path: string): LiveFile => ({ path, kind: 'flow', format: 'json', title: path, valid: true });

const initialDoc = useDoc.getState();
const initialWorkspace = useWorkspace.getState();
const doc = () => useDoc.getState();

let disk: Record<string, string>;
let puts: Put[];
let events: string[];
/** Answers of the next saves and reads wait for these. */
let saveGate: Promise<void> | undefined;
let openGate: Promise<void> | undefined;
let stops: (() => void)[];

function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const wait = new Promise<void>((done) => {
    open = done;
  });
  return { wait, open };
}

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  disk = { 'a.json': flow('A'), 'b.json': flow('B') };
  puts = [];
  events = [];
  saveGate = undefined;
  openGate = undefined;
  stops = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/files') return Response.json({ dir: '/work', files: Object.keys(disk).map(listed) });
      if (url.pathname !== '/api/source') return new Response('{}', { status: 404 });
      if (init?.method === 'PUT') {
        const body = PutSchema.parse(JSON.parse(String(init.body)));
        puts.push({ ...body, keepalive: init.keepalive === true });
        if (init.keepalive !== true) await saveGate;
        if (body.base !== undefined && disk[body.file] !== body.base) return Response.json({ error: 'changed' }, { status: 409 });
        disk[body.file] = body.text;
        events.push(`saved ${body.file}`);
        return Response.json({ ok: true });
      }
      await openGate;
      const file = url.searchParams.get('file') ?? '';
      events.push(`read ${file}`);
      const text = disk[file];
      return text === undefined ? Response.json({ error: 'not found' }, { status: 404 }) : new Response(text);
    }),
  );
  useDoc.setState(initialDoc, true);
  useWorkspace.setState({ ...initialWorkspace, files: Object.keys(disk).map(listed), ready: true, dir: '/work', current: undefined }, true);
  useUi.setState({ toast: undefined });
});

afterEach(() => {
  for (const stop of stops) stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openFile(path: string): Promise<void> {
  await switchFile(path);
  await vi.waitFor(() => expect(doc()).toMatchObject({ file: path, loading: false }));
}

const leaveWatch = (isOnline = true): void => void stops.push(watchLeave(() => isOnline, (file) => useWorkspace.getState().current === file));
const asksBeforeLeaving = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const goAway = (): boolean => window.dispatchEvent(new Event('pagehide'));

describe('closing or reloading the tab', () => {
  it('sends the change that autosave did not send yet, without asking', async () => {
    await openFile('a.json');
    leaveWatch();
    doc().setText(flow('A2'));
    expect(asksBeforeLeaving()).toBe(false);
    goAway();
    expect(puts).toEqual([{ file: 'a.json', text: flow('A2'), base: flow('A'), keepalive: true }]);
    await vi.waitFor(() => expect(disk['a.json']).toBe(flow('A2')));
  });

  it('does nothing when everything is saved', async () => {
    await openFile('a.json');
    leaveWatch();
    expect(asksBeforeLeaving()).toBe(false);
    goAway();
    expect(puts).toEqual([]);
  });

  it.each([
    ['autosave is off', () => (doc().setAutosave(false), doc().setText(flow('A2')))],
    ['the text does not parse', () => doc().setText('{')],
    ['the file changed on the disk', () => (doc().setText(flow('A2')), useDoc.setState({ diskConflict: true }))],
    ['the last save failed', () => (doc().setText(flow('A2')), useDoc.setState({ saveState: 'error' }))],
    ['the change is too big to outlive the page', () => doc().setText(flow('x'.repeat(LEAVE_BYTES)))],
  ])('asks when %s', async (_why, change) => {
    await openFile('a.json');
    leaveWatch();
    change();
    expect(asksBeforeLeaving()).toBe(true);
  });

  it('asks while the server is away', async () => {
    await openFile('a.json');
    leaveWatch(false);
    doc().setText(flow('A2'));
    expect(asksBeforeLeaving()).toBe(true);
  });

  it('counts bytes and not letters', async () => {
    await openFile('a.json');
    leaveWatch();
    doc().setText(flow('ñ'.repeat(LEAVE_BYTES * 0.6)));
    expect(asksBeforeLeaving()).toBe(true);
  });

  it('with a save in flight, the last text gets there whether that save did or not', async () => {
    for (const isWritten of [false, true]) {
      puts = [];
      disk['a.json'] = flow('A');
      useDoc.setState(initialDoc, true);
      useWorkspace.setState({ current: undefined });
      saveGate = undefined;
      await openFile('a.json');
      const stop = watchLeave(() => true, () => true);
      const held = gate();
      saveGate = held.wait;
      doc().setText(flow('A2'));
      void doc().persist();
      doc().setText(flow('A3'));
      if (isWritten) disk['a.json'] = flow('A2');
      expect(asksBeforeLeaving()).toBe(false);
      goAway();
      await vi.waitFor(() => expect(disk['a.json']).toBe(flow('A3')));
      held.open();
      stop();
      await vi.waitFor(() => expect(doc().saveState).not.toBe('saving'));
    }
  });

  it('a page that comes back goes on without a false conflict', async () => {
    await openFile('a.json');
    leaveWatch();
    doc().setText(flow('A2'));
    goAway();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await vi.waitFor(() => expect(doc()).toMatchObject({ saveState: 'saved', saved: flow('A2'), diskConflict: false }));
    doc().setText(flow('A3'));
    await doc().persist();
    expect(disk['a.json']).toBe(flow('A3'));
    expect(doc().diskConflict).toBe(false);
  });
});

describe('undo, redo and typing in quick order', () => {
  const type = (text: string, afterMs: number): void => {
    vi.setSystemTime(Date.now() + afterMs);
    doc().setText(text);
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: 100_000 });
    useDoc.setState({ file: 'a.json', text: 'A', saved: 'A', autosave: false });
  });

  it('typing right after an undo keeps the text it came back to', () => {
    type('B', 0);
    doc().undo();
    type('C', 400);
    expect(doc()).toMatchObject({ text: 'C', past: ['A'], future: [] });
    type('CC', 100);
    expect(doc().past).toEqual(['A']);
    doc().undo();
    expect(doc().text).toBe('A');
    doc().redo();
    expect(doc().text).toBe('CC');
  });

  it('typing right after a redo keeps the redone text', () => {
    type('B', 0);
    type('BB', 100);
    doc().undo();
    doc().redo();
    type('D', 100);
    expect(doc()).toMatchObject({ text: 'D', past: ['A', 'BB'] });
    doc().undo();
    expect(doc().text).toBe('BB');
    doc().undo();
    expect(doc().text).toBe('A');
  });

  it('after taking the text of the disk, what is typed next can be undone alone', async () => {
    vi.useRealTimers();
    type('B', 0);
    await doc().resolveConflict('disk');
    doc().setText('C');
    expect(doc().past).toEqual(['A', 'B', flow('A')]);
  });
});

describe('going to another file', () => {
  const start = async (path: string): Promise<void> => {
    stops.push(useWorkspace.getState().start());
    await openFile(path);
  };

  it('by the address (a link, Back, or written by hand) saves the open file first', async () => {
    await start('a.json');
    doc().setText(flow('A2'));
    events = [];
    location.hash = '#b.json';
    await vi.waitFor(() => expect(doc()).toMatchObject({ file: 'b.json', text: flow('B') }));
    expect(disk['a.json']).toBe(flow('A2'));
    expect(events).toEqual(['saved a.json', 'read b.json']);
  });

  it('by the address asks about what cannot be saved, and staying puts the address back', async () => {
    await start('a.json');
    doc().setText('{');
    const ask = vi.fn(() => false);
    vi.stubGlobal('confirm', ask);
    location.hash = '#b.json';
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(location.hash).toBe('#a.json'));
    expect(doc()).toMatchObject({ file: 'a.json', text: '{' });
    expect(useWorkspace.getState().current).toBe('a.json');
  });

  it('waits for a save in flight, and the last file asked for wins', async () => {
    disk['c.json'] = flow('C');
    await openFile('a.json');
    const held = gate();
    saveGate = held.wait;
    doc().setText(flow('A2'));
    void doc().persist();
    doc().setText(flow('A3'));
    const toB = switchFile('b.json');
    const toC = switchFile('c.json');
    expect(doc().file).toBe('a.json');
    held.open();
    expect(await Promise.all([toB, toC])).toEqual([false, true]);
    await vi.waitFor(() => expect(doc()).toMatchObject({ file: 'c.json', text: flow('C') }));
    expect(disk).toMatchObject({ 'a.json': flow('A3'), 'b.json': flow('B') });
  });

  it('a late save never writes its state in the file open now', async () => {
    await openFile('a.json');
    const held = gate();
    saveGate = held.wait;
    doc().setText(flow('A2'));
    const saving = doc().persist();
    const queued = doc().persist();
    await doc().open('b.json');
    held.open();
    await Promise.all([saving, queued]);
    expect(doc()).toMatchObject({ file: 'b.json', text: flow('B'), saved: flow('B'), saveState: 'saved', diskConflict: false });
    expect(puts.every((put) => put.file === 'a.json')).toBe(true);
  });

  it('says it when a late save fails', async () => {
    await openFile('a.json');
    const held = gate();
    saveGate = held.wait;
    doc().setText(flow('A2'));
    const saving = doc().persist();
    disk['a.json'] = flow('other');
    await doc().open('b.json');
    held.open();
    await saving;
    expect(doc()).toMatchObject({ saveState: 'saved', diskConflict: false });
    expect(useUi.getState().toast).toContain('a.json');
  });

  it('never shows the old text under the new name, and cannot be edited, while it loads', async () => {
    await openFile('a.json');
    const held = gate();
    openGate = held.wait;
    await switchFile('b.json');
    expect(doc()).toMatchObject({ file: 'b.json', loading: true, text: '', past: [] });
    doc().setText('typed too early');
    expect(doc().text).toBe('');
    held.open();
    await vi.waitFor(() => expect(doc()).toMatchObject({ text: flow('B'), loading: false }));
  });

  it('a file that cannot be opened says why and leaves nothing under its name', async () => {
    await openFile('a.json');
    await switchFile('none.json');
    await vi.waitFor(() => expect(useWorkspace.getState().current).toBeUndefined());
    expect(doc()).toMatchObject({ file: undefined, text: '', loading: false });
    expect(useUi.getState().toast).toContain('none.json');
    expect(location.hash).toBe('');
    await openFile('a.json');
    expect(doc().text).toBe(flow('A'));
  });

  it('an earlier answer for the same file does not replace what was typed since', async () => {
    const held = gate();
    openGate = held.wait;
    const first = doc().open('a.json');
    await Promise.all([doc().open('b.json').catch(() => undefined), Promise.resolve(held.open())]);
    openGate = undefined;
    await doc().open('a.json');
    doc().setText(flow('typed'));
    await first;
    expect(doc().text).toBe(flow('typed'));
  });

  it('a conflict answered late does not reach the file open now', async () => {
    await openFile('a.json');
    doc().setText(flow('A2'));
    const held = gate();
    openGate = held.wait;
    const answer = doc().resolveConflict('disk');
    const opening = doc().open('b.json');
    held.open();
    await Promise.all([answer, opening]);
    expect(doc()).toMatchObject({ file: 'b.json', text: flow('B') });
  });

  it('an address that cannot be read goes to the start screen', async () => {
    await start('a.json');
    location.hash = '#50%';
    await vi.waitFor(() => expect(useWorkspace.getState().current).toBeUndefined());
  });
});

describe('a file deleted under unsaved changes', () => {
  const deleted = async (): Promise<void> => {
    stops.push(useWorkspace.getState().start());
    await openFile('a.json');
    doc().setAutosave(false);
    doc().setText(flow('A2'));
    delete disk['a.json'];
    await useWorkspace.getState().refresh();
  };

  it('stays open as a conflict, and keeping mine writes it again', async () => {
    await deleted();
    expect(useWorkspace.getState().current).toBe('a.json');
    expect(doc()).toMatchObject({ text: flow('A2'), diskConflict: true });
    await doc().resolveConflict('mine');
    expect(disk['a.json']).toBe(flow('A2'));
    expect(doc()).toMatchObject({ saveState: 'saved', diskConflict: false, text: flow('A2') });
  });

  it('taking the disk leaves it', async () => {
    await deleted();
    await doc().resolveConflict('disk');
    await vi.waitFor(() => expect(useWorkspace.getState().current).toBeUndefined());
  });
});

it('starts with an address that cannot be read', async () => {
  history.replaceState(null, '', '/#50%');
  vi.resetModules();
  const fresh = await import('./workspace');
  expect(fresh.useWorkspace.getState().current).toBeUndefined();
});
