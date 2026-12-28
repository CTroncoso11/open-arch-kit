import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extname, nameFrom } from 'oak-format/engine/names.js';
import { formatOf, SOURCE_EXTENSIONS, type SourceFormat } from './source.js';

type RuleSystem = 'posix' | 'win32';

/** Both rules follow the Windows (win32) path rules: a backslash separates segments and a drive letter is skipped. */
const RULES: readonly { rule: string; system: RuleSystem }[] = [
  { rule: 'formatOf', system: 'win32' },
  { rule: 'nameFrom', system: 'win32' },
];

const formatFor = (system: RuleSystem, path: string): SourceFormat | undefined => {
  if (/\.excalidraw\.json$/i.test(path)) return 'excalidraw';
  const ext = system === 'posix' ? posix.extname(path) : win32.extname(path);
  return SOURCE_EXTENSIONS[ext.toLowerCase()];
};

const nameFor = (system: RuleSystem, path: string): string => {
  const extname = system === 'posix' ? posix.extname(path) : win32.extname(path);
  return system === 'posix' ? posix.basename(path, extname) : win32.basename(path, extname);
};

const CASES: readonly { path: string; sameInPosix: boolean }[] = [
  { path: 'dir/archivo.json', sameInPosix: true },
  { path: 'x.json/', sameInPosix: true },
  { path: 'x.json//', sameInPosix: true },
  { path: 'dir/../x.json', sameInPosix: true },
  { path: '..', sameInPosix: true },
  { path: '.', sameInPosix: true },
  { path: '.oak', sameInPosix: true },
  { path: '.json', sameInPosix: true },
  { path: '..json', sameInPosix: true },
  { path: 'foo.', sameInPosix: true },
  { path: 'a..b', sameInPosix: true },
  { path: 'a/b/', sameInPosix: true },
  { path: 'x.json/.', sameInPosix: true },
  { path: 'x.json/..', sameInPosix: true },
  { path: 'a\\b.json', sameInPosix: false },
  { path: 'dir.dir\\file', sameInPosix: false },
  { path: 'x.json\\', sameInPosix: false },
  { path: 'x.json\\.', sameInPosix: false },
  { path: 'C:\\dir\\x.json', sameInPosix: false },
];

describe('file name rules', () => {
  it('says which system each rule follows', () => {
    expect(RULES).toEqual([
      { rule: 'formatOf', system: 'win32' },
      { rule: 'nameFrom', system: 'win32' },
    ]);
  });

  it.each(CASES)('$path matches node:path win32, the system both rules follow', ({ path, sameInPosix }) => {
    expect(formatOf(path)).toBe(formatFor('win32', path));
    expect(nameFrom(path)).toBe(nameFor('win32', path));
    if (sameInPosix) {
      expect(formatOf(path)).toBe(formatFor('posix', path));
      expect(nameFrom(path)).toBe(nameFor('posix', path));
    }
  });

  it('would differ from node:path posix on backslashes', () => {
    expect(nameFrom('a\\b.json')).toBe('b');
    expect(nameFor('posix', 'a\\b.json')).toBe('a\\b');
    expect(formatOf('dir.dir\\file')).toBeUndefined();
    expect(formatFor('posix', 'dir.dir\\file')).toBeUndefined();
  });

  it('treats a colon after a letter as a drive only before a separator', () => {
    expect(nameFrom('v:1.json')).toBe(posix.basename('v:1.json', posix.extname('v:1.json')));
    expect(nameFrom('v:1.json')).toBe('v:1');
    expect(extname('v:1.json')).toBe('.json');
    expect(formatOf('v:1.json')).toBe('json');
    expect(nameFrom('C:.json')).toBe('C:');
    expect(nameFrom('C:\\x.json')).toBe(win32.basename('C:\\x.json', win32.extname('C:\\x.json')));
    expect(nameFrom('C:/x.json')).toBe('x');
    expect(extname('C:\\x.json')).toBe('.json');
    expect(formatOf('C:\\x.json')).toBe('json');
  });
});
