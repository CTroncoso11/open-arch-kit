import { Suspense, useState, type ReactNode } from 'react';

/** Mounts a lazy part the first time `when` holds and keeps it mounted after, so it keeps its state as before; until then its code is not downloaded. */
export function LoadWhen({ when, children }: { when: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(when);
  if (when && !seen) setSeen(true);
  return seen || when ? <Suspense fallback={null}>{children}</Suspense> : null;
}
