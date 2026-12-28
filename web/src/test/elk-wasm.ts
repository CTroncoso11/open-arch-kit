import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WASM = fileURLToPath(new URL('../../../node_modules/@openedges/elk-layout/dist/wasm/org_eclipse_elk_wasm_bg.wasm', import.meta.url));

/** The layout engine as a server gives it to the drawing worker. */
export const elkWasmResponse = (contentType = 'application/wasm'): Response =>
  new Response(readFileSync(WASM), { headers: { 'content-type': contentType } });
