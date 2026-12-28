import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import type { Plugin } from 'vite';

const compress = promisify(brotliCompress);

/** Leaves a brotli copy (`.br`) beside each WebAssembly file of the build: the best level takes too long for a server that must answer. */
export function wasmBrotli(): Plugin {
  return {
    name: 'oak-wasm-brotli',
    apply: 'build',
    async writeBundle({ dir }, bundle) {
      if (dir === undefined) return;
      const files = Object.keys(bundle).filter((name) => name.endsWith('.wasm')).map((name) => join(dir, name));
      await Promise.all(
        files.map(async (file) => {
          const body = await readFile(file);
          await writeFile(`${file}.br`, await compress(body, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
        }),
      );
    },
  };
}
