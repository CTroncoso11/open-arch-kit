import type { ElkNode } from '@openedges/elk-layout';
import * as glue from 'elk-rs/dist/wasm/org_eclipse_elk_wasm.js';
import wasmUrl from 'elk-rs/dist/wasm/org_eclipse_elk_wasm_bg.wasm?url';
import guardWasmStack from 'elk-rs/js/wasm-stack-guard.js';
import { failureOf, HttpError } from 'oak-format/engine/failure.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { hasStopped, orderWith, type RustElk } from 'oak-format/engine/platform/rust-elk.js';
import { fetchOk } from './fetch-ok';
import type { JobOutcome } from './protocol';

const DOWNLOAD_TIMEOUT_MS = 120_000;
/** A module with one SIMD instruction, the newest feature that the engine needs. */
const SIMD_MODULE = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);

let engine: Promise<RustElk> | undefined;
let loadProblem: JobOutcome | undefined;
let onLoading: (loading: boolean) => void = () => undefined;

/** Tells when the download of the engine starts and ends: it is not time spent on the drawing. */
export function watchEngineLoading(watch: (loading: boolean) => void): void {
  onLoading = watch;
}

/** Why the engine could not be loaded since the last call: the renderers turn that error into one of the diagram. */
export function takeLoadProblem(): JobOutcome | undefined {
  const problem = loadProblem;
  loadProblem = undefined;
  return problem;
}

const canRunEngine = (): boolean => typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD_MODULE);

function problemOf(err: unknown): JobOutcome {
  if (err instanceof HttpError) return err.status === 404 ? { type: 'missing' } : { type: 'failed', failure: failureOf(err) };
  // Firefox reads a compressed file that was cut as a whole one, so a browser that can run the engine only lost the network.
  return { type: canRunEngine() ? 'offline' : 'unsupported' };
}

async function loadEngine(): Promise<RustElk> {
  if (!canRunEngine()) throw new Error('This browser cannot run the layout engine.');
  const res = await fetchOk(wasmUrl, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  const streams = res.headers.get('content-type') === 'application/wasm';
  const module = await (streams ? WebAssembly.compileStreaming(res) : WebAssembly.compile(await res.arrayBuffer()));
  glue.initSync({ module });
  return guardWasmStack(glue, true);
}

async function startEngine(): Promise<RustElk> {
  onLoading(true);
  try {
    return await loadEngine();
  } catch (err) {
    engine = undefined;
    loadProblem = problemOf(err);
    throw new Error(serverTexts().render.layoutStopped, { cause: err });
  } finally {
    onLoading(false);
  }
}

/** ELK in this thread, which is already a worker. The engine is fetched the first time that a diagram needs it. */
export async function browserElk(graph: ElkNode): Promise<ElkNode> {
  engine ??= startEngine();
  const rust = await engine;
  try {
    return orderWith(rust, graph);
  } catch (err) {
    throw hasStopped(err) ? new Error(serverTexts().render.layoutStopped, { cause: err }) : err;
  }
}
