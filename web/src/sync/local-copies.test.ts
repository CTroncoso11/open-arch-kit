// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepTalk, readTalks } from '../assist/talk';
import { setupDom } from '../test/setup-dom';
import { dropLocalCopy, localCopyName, oldCopyOf, pruneLocalCopies } from './local-copies';

setupDom();
afterEach(() => vi.unstubAllGlobals());

function fakeIndexedDb(names: string[]): string[] {
  const deleted: string[] = [];
  vi.stubGlobal('indexedDB', {
    databases: async () => names.map((name) => ({ name, version: 1 })),
    deleteDatabase: (name: string) => deleted.push(name),
  });
  return deleted;
}

describe('browser copies of shared documents', () => {
  it('drops the copy of one document', () => {
    const deleted = fakeIndexedDb([]);
    dropLocalCopy('d1');
    expect(deleted).toEqual([localCopyName('d1'), 'dk-d1']);
  });

  it('prunes the copies of documents that are no longer listed, and nothing else', async () => {
    const deleted = fakeIndexedDb(['oak-d1', 'dk-d2', 'oak-gone', 'dk-gone', 'otra-base']);
    await pruneLocalCopies(['d1', 'd2']);
    expect(deleted).toEqual(['oak-gone', 'dk-gone']);
  });

  it('finds the copy a document had before the rename', async () => {
    fakeIndexedDb(['dk-d1', 'oak-d2']);
    expect(await oldCopyOf(localCopyName('d1'))).toBe('dk-d1');
    expect(await oldCopyOf(localCopyName('d2'))).toBeUndefined();
  });

  it('does nothing where IndexedDB cannot list its databases', async () => {
    vi.stubGlobal('indexedDB', { deleteDatabase: () => undefined });
    await expect(pruneLocalCopies([])).resolves.toBeUndefined();
  });
});

describe('conversations with the assistant', () => {
  const talk = (dir: string, file: string): void => keepTalk({ dir, file }, [{ prompt: 'Agrega B', summary: 'Listo.' }], true);
  const files = (): string[] => readTalks().map(({ dir, file }) => `${dir}${file}`);

  it('go with their document, and those of files on this computer stay', async () => {
    fakeIndexedDb([]);
    for (const file of ['d1.oak', 'd2.json', 'gone.oak']) talk('', file);
    talk('/casa/', 'gone.oak');
    dropLocalCopy('d1');
    expect(files()).toEqual(['d2.json', 'gone.oak', '/casa/gone.oak']);
    await pruneLocalCopies(['d2']);
    expect(files()).toEqual(['d2.json', '/casa/gone.oak']);
  });
});
