import type { Region } from './background-rendering';
import type { BackgroundDesign } from './design';
import type { RenderedBand, RenderJob } from './render-job';

/** Starts a worker that renders bands (background.worker.ts); replaced in tests. */
export type StartWorker = () => Worker;

/** Starts the background worker, bundled as a file of its own. */
export function startBackgroundWorker(): Worker {
  return new Worker(new URL('./background.worker', import.meta.url), { type: 'module' });
}

/** How many rows a band has: small enough to share out, large enough to be worth sending. */
export const BAND = 32;

/** How many workers to start: all the cores but the page's own, at most six, at least one. */
function poolSize(): number {
  const cores = globalThis.navigator?.hardwareConcurrency ?? 2;
  return Math.max(1, Math.min(6, cores - 1));
}

/** A band waiting for a worker, or being rendered by one. */
interface Task {
  job: RenderJob;
  cancelled: () => boolean;
  done: (band: RenderedBand | null) => void;
}

/**
 * Workers that render background designs a band of rows at a time, side by side, off the page's thread. Started when
 * first needed; one queue of bands for all of them, so a new render and a finished picture share them. A render that
 * is cancelled sends no more of its bands; should a worker fail, the pool stops ({@link broken}) and the page renders
 * on its own thread instead.
 */
export class RenderPool {
  private workers: Worker[] | null = null;
  private readonly idle: Worker[] = [];
  private readonly running = new Map<Worker, Task>();
  private readonly queue: Task[] = [];
  private readonly versions = new WeakMap<BackgroundDesign, number>();
  private nextVersion = 1;
  private nextId = 1;
  /** Whether a worker failed: then nothing more is rendered here. */
  broken = false;

  constructor(
    private readonly start: StartWorker = startBackgroundWorker,
    private readonly size = poolSize(),
  ) {}

  /** Whether it can render: there are workers in this browser, and none has failed. */
  get available(): boolean {
    return !this.broken && typeof Worker !== 'undefined';
  }

  /**
   * Renders a region's rows in bands across the workers, handing each band on as it comes (not always in order).
   * Resolves to whether every band was rendered: false once {@code cancelled} answers true, or a worker failed.
   */
  render(
    design: BackgroundDesign,
    region: Region,
    onBand: (band: RenderedBand) => void,
    cancelled: () => boolean = () => false,
  ): Promise<boolean> {
    if (!this.started()) {
      return Promise.resolve(false);
    }
    const version = this.versionOf(design);
    const bands = Math.ceil(region.rows / BAND);
    if (bands === 0) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let left = bands;
      let whole = true;
      for (let b = 0; b < bands; b++) {
        const firstRow = b * BAND;
        const endRow = Math.min(region.rows, firstRow + BAND);
        this.queue.push({
          job: { id: this.nextId++, version, design, region, firstRow, endRow },
          cancelled,
          done: (band) => {
            if (band && !cancelled()) {
              onBand(band);
            } else {
              whole = false;
            }
            if (--left === 0) {
              resolve(whole && !cancelled());
            }
          },
        });
      }
      this.pump();
    });
  }

  /** The same number for the same design, so a worker compiles it once. */
  private versionOf(design: BackgroundDesign): number {
    let version = this.versions.get(design);
    if (version === undefined) {
      version = this.nextVersion++;
      this.versions.set(design, version);
    }
    return version;
  }

  /** Starts the workers, the first time; whether there are any. */
  private started(): boolean {
    if (!this.available) {
      return false;
    }
    if (!this.workers) {
      try {
        this.workers = Array.from({ length: this.size }, () => this.startOne());
        this.idle.push(...this.workers);
      } catch {
        this.fail();
        return false;
      }
    }
    return true;
  }

  private startOne(): Worker {
    const worker = this.start();
    worker.onmessage = (event: MessageEvent<RenderedBand>) => {
      const task = this.running.get(worker);
      this.running.delete(worker);
      this.idle.push(worker);
      task?.done(event.data);
      this.pump();
    };
    worker.onerror = () => this.fail();
    return worker;
  }

  /** Gives waiting bands to idle workers; a cancelled render's bands are dropped. */
  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const task = this.queue.shift()!;
      if (task.cancelled()) {
        task.done(null);
        continue;
      }
      const worker = this.idle.pop()!;
      this.running.set(worker, task);
      worker.postMessage(task.job);
    }
  }

  /** A worker failed: every band waiting or being rendered is given up, and the pool stops. */
  private fail(): void {
    this.broken = true;
    for (const worker of this.workers ?? []) {
      worker.terminate();
    }
    const tasks = [...this.running.values(), ...this.queue];
    this.running.clear();
    this.queue.length = 0;
    this.idle.length = 0;
    this.workers = [];
    for (const task of tasks) {
      task.done(null);
    }
  }
}
