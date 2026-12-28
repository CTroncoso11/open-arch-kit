import { readPack } from 'oak-format/engine/model/four/pack.js';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { packages } from '../../api/packages';

const cache = new Map<string, Promise<PackageCopy>>();

/** Reads the copy of one published version, once per page; a failed read can be tried again. */
export function loadPackageCopy(owner: string, name: string, version: number): Promise<PackageCopy> {
  const key = `${owner}/${name}@${version}`;
  const found = cache.get(key);
  if (found) return found;
  const task = packages.version(owner, name, version).then((data) => {
    const read = readPack(data.text);
    if ('errors' in read) throw new Error(read.errors.join('. '));
    return read.pack.copy;
  });
  cache.set(key, task);
  task.catch(() => {
    if (cache.get(key) === task) cache.delete(key);
  });
  return task;
}

/** Forgets the copies already read, so a test starts with an empty page cache. */
export function resetPackageCopyCache(): void {
  cache.clear();
}
