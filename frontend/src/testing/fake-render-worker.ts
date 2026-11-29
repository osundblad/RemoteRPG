import { JobRenderer, RenderedBand, RenderJob } from '../app/backgrounds/render-job';

/**
 * A stand-in for the background worker in tests (jsdom has no workers): it renders each job a moment later, as the
 * real one does, or fails when told to.
 */
export class FakeRenderWorker {
  static started = 0;
  static fail = false;
  onmessage: ((event: MessageEvent<RenderedBand>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  terminated = false;
  private readonly renderer = new JobRenderer();

  constructor() {
    FakeRenderWorker.started++;
  }

  postMessage(job: RenderJob): void {
    queueMicrotask(() => {
      if (FakeRenderWorker.fail) {
        this.onerror?.(new Event('error'));
      } else if (!this.terminated) {
        this.onmessage?.({ data: this.renderer.render(job) } as MessageEvent<RenderedBand>);
      }
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  /** As it was before any test. */
  static reset(): void {
    FakeRenderWorker.started = 0;
    FakeRenderWorker.fail = false;
  }
}
