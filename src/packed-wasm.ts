import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

/** A browser compiles WebAssembly while it downloads only when the type is exactly this one, without a charset. */
export const WASM_TYPE = 'application/wasm';
/** For the compressed file and for the plain one, so that a cache does not mix them. */
export const WASM_VARY = { vary: 'accept-encoding' } as const;

export interface PackedWasm {
  encoding: 'br' | 'gzip';
  body: Buffer;
}

const compress = promisify(gzip);

/** Brotli takes seconds, so the build of the panel leaves it ready beside the file. */
const READ: Record<PackedWasm['encoding'], (file: string) => Promise<Buffer>> = {
  br: (file) => readFile(`${file}.br`),
  gzip: async (file) => compress(await readFile(file), { level: 9 }),
};
const kept = new Map<string, Promise<PackedWasm | undefined>>();

function packed(file: string, encoding: PackedWasm['encoding']): Promise<PackedWasm | undefined> {
  const key = `${encoding} ${file}`;
  const known = kept.get(key);
  if (known) return known;
  const reading = READ[encoding](file).then(
    (body) => ({ encoding, body }),
    () => {
      kept.delete(key);
      return undefined;
    },
  );
  kept.set(key, reading);
  return reading;
}

/**
 * A WebAssembly file of the panel in the smallest form that the browser takes; undefined for any other file, and when
 * there is none. The layout engine goes from 5.8 MB to 1.2 MB (brotli) or 1.9 MB (gzip). Each form is made once:
 * `file` has a hash in its name, so it never changes.
 */
export async function packedWasm(file: string, acceptEncoding: string | string[] | undefined): Promise<PackedWasm | undefined> {
  if (!file.endsWith('.wasm')) return undefined;
  const accepts = String(acceptEncoding);
  const brotli = /\bbr\b(?!\s*;\s*q=0)/i.test(accepts) ? await packed(file, 'br') : undefined;
  return brotli ?? (/\bgzip\b(?!\s*;\s*q=0)/i.test(accepts) ? packed(file, 'gzip') : undefined);
}
