/** Starts a worker that keeps the time (steady-timer.worker.ts); replaced in tests. */
export type StartTimerWorker = () => Worker;

/** Starts the worker that keeps the time, bundled as a file of its own. */
function startTimerWorker(): Worker {
  return new Worker(new URL('./steady-timer.worker', import.meta.url), { type: 'module' });
}

/**
 * Calls {@code tick} every {@code ms} milliseconds, also while the browser shows another tab or window: it slows a
 * hidden page's own timers down, to once a minute after a while, but not a worker's, nor what the worker tells the
 * page. Without workers, or when this one fails (its file is gone after a new version, say), the page's own timer does
 * it. Returns what stops it.
 */
export function steadyInterval(
  tick: () => void,
  ms: number,
  start: StartTimerWorker = startTimerWorker,
): () => void {
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  const usePagesTimer = () => {
    worker?.terminate();
    worker = null;
    if (!stopped) {
      timer ??= setInterval(tick, ms);
    }
  };
  try {
    worker = start();
    worker.onmessage = () => {
      if (!stopped) {
        tick();
      }
    };
    worker.onerror = usePagesTimer;
    worker.postMessage(ms);
  } catch {
    usePagesTimer(); // no workers in this browser, or none may be started
  }
  return () => {
    stopped = true;
    worker?.terminate();
    worker = null;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}
