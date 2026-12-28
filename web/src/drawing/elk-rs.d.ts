declare module 'elk-rs/js/wasm-stack-guard.js' {
  /** The same functions; after a call that breaks the instance, the next one gets a new instance. */
  export default function guardWasmStack<T extends object>(wasm: T, synchronous: boolean): T;
}
