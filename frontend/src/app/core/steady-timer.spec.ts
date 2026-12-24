import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steadyInterval } from './steady-timer';

/** A worker the test plays the part of. */
class FakeTimerWorker {
  onmessage: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();
}

describe('steadyInterval', () => {
  let worker: FakeTimerWorker;
  const start = () => worker as unknown as Worker;

  beforeEach(() => {
    vi.useFakeTimers();
    worker = new FakeTimerWorker();
  });

  afterEach(() => vi.useRealTimers());

  it('goes by the worker, not by a timer of the page, which the browser slows down when hidden', () => {
    const tick = vi.fn();
    steadyInterval(tick, 5_000, start);
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(5_000);

    vi.advanceTimersByTime(60_000);
    expect(tick).not.toHaveBeenCalled();

    worker.onmessage!();
    worker.onmessage!();
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('ends the worker when stopped, and takes no tick still on its way', () => {
    const tick = vi.fn();
    const stop = steadyInterval(tick, 5_000, start);
    stop();
    expect(worker.terminate).toHaveBeenCalled();
    worker.onmessage!();
    expect(tick).not.toHaveBeenCalled();
  });

  it("goes on by the page's own timer when the worker fails", () => {
    const tick = vi.fn();
    const stop = steadyInterval(tick, 5_000, start);
    worker.onerror!();
    expect(worker.terminate).toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(tick).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(10_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('starts no timer for a worker that fails after it was stopped', () => {
    const tick = vi.fn();
    const stop = steadyInterval(tick, 5_000, start);
    const failed = worker.onerror!;
    stop();
    failed();
    vi.advanceTimersByTime(10_000);
    expect(tick).not.toHaveBeenCalled();
  });

  it("goes by the page's own timer when no worker can be started", () => {
    const tick = vi.fn();
    steadyInterval(tick, 5_000, () => {
      throw new Error('no workers here');
    });
    vi.advanceTimersByTime(5_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
