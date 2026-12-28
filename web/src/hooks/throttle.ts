export interface Throttled {
  (): void;
  cancel: () => void;
}

/** Runs `fn` at once, then at most once per `ms`: calls in between collapse into one trailing run. */
export function throttle(fn: () => void, ms: number): Throttled {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  const run = (): void => {
    timer = undefined;
    last = Date.now();
    fn();
  };
  const call = (): void => {
    if (timer !== undefined) return;
    const wait = last + ms - Date.now();
    if (wait <= 0) run();
    else timer = setTimeout(run, wait);
  };
  return Object.assign(call, {
    cancel: (): void => {
      clearTimeout(timer);
      timer = undefined;
    },
  });
}
