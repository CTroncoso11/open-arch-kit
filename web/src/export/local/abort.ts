export const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}
