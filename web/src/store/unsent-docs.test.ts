// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCloud } from '../components/cloud/state';
import { json, setupDom, stubFetch } from '../test/setup-dom';
import { IDLE_SYNC, useSync } from '../sync/status';
import { useDoc } from './doc';
import { markUnsent, unsentDocs, watchUnsent } from './unsent-docs';

setupDom();

let stop: () => void = () => undefined;

beforeEach(() => {
  localStorage.clear();
  useDoc.setState({ file: 'd1.json', saveState: 'saved' });
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', status: 'online', synced: true });
  stop = watchUnsent();
});
afterEach(() => stop());

describe('the shared documents with changes that the server does not have', () => {
  it('are noted while the changes wait, and until the server has them all', () => {
    useSync.setState({ status: 'offline', synced: false });
    useDoc.setState({ saveState: 'dirty' });
    expect(unsentDocs()).toEqual(['d1']);
    // Opened again without a connection: nothing new was written, but the old changes still wait.
    useDoc.setState({ saveState: 'saved' });
    expect(unsentDocs()).toEqual(['d1']);
    useSync.setState({ status: 'online', synced: true });
    expect(unsentDocs()).toEqual([]);
  });

  it('do not take the state of another document', () => {
    useDoc.setState({ file: 'd2.json', saveState: 'dirty' });
    expect(unsentDocs()).toEqual([]);
  });

  it('keep their copy when the server stops listing them; the others lose it', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('indexedDB', {
      databases: () => Promise.resolve(['oak-d1', 'oak-d7', 'oak-d8'].map((name) => ({ name, version: 1 }))),
      deleteDatabase: (name: string) => deleted.push(name),
    });
    markUnsent('d7', true);
    stubFetch(() => json([]));
    useCloud.setState({ space: null, current: undefined });
    await useCloud.getState().refresh();
    expect(useCloud.getState().listError).toBe('');
    await vi.waitFor(() => expect(deleted).toContain('oak-d8'));
    expect(deleted).not.toContain('oak-d7');
  });
});
