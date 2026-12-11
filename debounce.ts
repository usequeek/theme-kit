/**
 * A trailing debounce with a ceiling: `fn` runs `wait` ms after the last call, but never later than `maxWait` ms after the first call of
 * a burst, so a page that animates its layout every frame still reports its size and boxes (a plain trailing debounce starves).
 */
export function debounceMax(fn: () => void, wait: number, maxWait: number): { call: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstAt = 0;
  const run = (): void => {
    clearTimeout(timer);
    timer = undefined;
    firstAt = 0;
    fn();
  };
  return {
    call: () => {
      const now = Date.now();
      if (firstAt === 0) firstAt = now;
      clearTimeout(timer);
      timer = setTimeout(run, Math.max(0, Math.min(wait, firstAt + maxWait - now)));
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      firstAt = 0;
    },
  };
}

/** The longest a burst of layout changes may delay a report to the dashboard. */
export const MAX_WAIT_MS = 500;
