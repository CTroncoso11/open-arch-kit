import { useSyncExternalStore } from 'react';

const COMPACT_QUERY = '(max-width: 639px)';

const compactQuery = (): MediaQueryList | undefined => (typeof matchMedia === 'function' ? matchMedia(COMPACT_QUERY) : undefined);

function onCompactChange(changed: () => void): () => void {
  const query = compactQuery();
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}

/** The window has no width for a list beside its detail: a dialog shows one of them at a time. */
export const useCompact = (): boolean => useSyncExternalStore(onCompactChange, () => compactQuery()?.matches ?? false);
