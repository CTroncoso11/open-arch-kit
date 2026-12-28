export interface FrameOnce {
  /** Asks for `work` at the next display frame; asking again before it runs changes nothing. */
  request: () => void;
  cancel: () => void;
}

/** Many requests between two display frames become one call of `work`. */
export function frameOnce(work: () => void): FrameOnce {
  let handle: number | undefined;
  return {
    request() {
      if (handle !== undefined) return;
      handle = requestAnimationFrame(() => {
        handle = undefined;
        work();
      });
    },
    cancel() {
      if (handle !== undefined) cancelAnimationFrame(handle);
      handle = undefined;
    },
  };
}
