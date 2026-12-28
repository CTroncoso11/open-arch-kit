import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { build } from 'vite';
import { wasmBrotli } from './wasm-brotli';

const WASM = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);

it('leaves a brotli copy beside each WebAssembly file, and of no other file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oak-wasm-brotli-'));
  try {
    await build({
      configFile: false,
      root: import.meta.dirname,
      publicDir: false,
      logLevel: 'silent',
      plugins: [
        wasmBrotli(),
        {
          name: 'oak-test-entry',
          resolveId: (id) => (id === 'virtual:entry' ? '\0virtual:entry' : null),
          load: (id) => (id === '\0virtual:entry' ? 'console.log(1);' : null),
          generateBundle() {
            this.emitFile({ type: 'asset', fileName: 'elk-a1b2.wasm', source: WASM });
          },
        },
      ],
      build: { outDir: dir, emptyOutDir: true, rollupOptions: { input: 'virtual:entry', output: { entryFileNames: 'app.js' } } },
    });
    expect((await readdir(dir)).sort()).toEqual(['app.js', 'elk-a1b2.wasm', 'elk-a1b2.wasm.br']);
    expect(brotliDecompressSync(await readFile(join(dir, 'elk-a1b2.wasm.br')))).toEqual(WASM);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
