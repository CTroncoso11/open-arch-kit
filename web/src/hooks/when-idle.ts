/** Long enough for the first screen to be drawn. */
const QUIET_MS = 1500;

/** Does `work` once the first screen is there and the browser has nothing to do. Returns the stop. */
export function whenIdle(work: () => void): () => void {
  let idle = 0;
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(work);
    else work();
  }, QUIET_MS);
  return () => {
    clearTimeout(timer);
    if (idle) cancelIdleCallback(idle);
  };
}
