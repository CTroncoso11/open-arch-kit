import { describe, expect, it } from 'vitest';
import { scanAll } from './imports.js';
import type { SourceFile } from './model.js';
import { scanFiles } from './scan-pool.js';

const WORKER = { worker: new URL('./scan-worker.ts', import.meta.url), workerOptions: { execArgv: ['--import', 'tsx'] } };
const script = (code: string): URL => new URL(`data:text/javascript,${encodeURIComponent(code)}`);

const PAD = `// ${'x'.repeat(50_000)}\n`;
const FILES: SourceFile[] = Array.from({ length: 24 }, (_, i) =>
  i % 3 === 0 ? { path: `py/m${i}.py`, content: `import lib${i}\n${PAD.replace('//', '#')}` } : { path: `src/f${i}.ts`, content: `${PAD}import { a } from './g${i}';\n` },
);

describe('scanFiles', () => {
  it('uses three cores when there are, and gives the same as one, in the same order', async () => {
    const one = await scanAll(FILES);
    expect(one.map(({ imports }) => imports[0]?.spec).slice(0, 3)).toEqual(['lib0', './g1', './g2']);
    expect(await scanFiles(FILES, { ...WORKER, available: 12 })).toEqual({ facts: one, cores: { used: 3, available: 12 } });
    expect(await scanFiles(FILES, { ...WORKER, available: 2 })).toEqual({ facts: one, cores: { used: 2, available: 2 } });
  });

  it('starts no thread with one core, or for a small repository', async () => {
    const worker = new URL('file:///never-started.js');
    expect(await scanFiles(FILES, { worker, available: 1 })).toEqual({ facts: await scanAll(FILES), cores: { used: 1, available: 1 } });
    expect((await scanFiles(FILES.slice(0, 2), { worker, available: 12 })).cores.used).toBe(1);
    expect(await scanFiles([], { worker, available: 12 })).toEqual({ facts: [], cores: { used: 1, available: 12 } });
  });

  it.each([
    ['does not exist', new URL('file:///not-here.js')],
    ['fails when it starts', script("throw new Error('no')")],
    ['closes with a pack in its hands', script("import { parentPort } from 'node:worker_threads'; parentPort.once('message', () => process.exit(1))")],
  ])('reads the files in this thread when the other %s', async (_, worker) => {
    expect(await scanFiles(FILES, { worker, available: 3 })).toEqual({ facts: await scanAll(FILES), cores: { used: 1, available: 3 } });
  }, 10_000);
});
