import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrameRequester, RenderScheduler } from './render-scheduler';

/** Frames that come only when the test says so. */
class FakeFrames implements FrameRequester {
  private next = 1;
  private readonly waiting = new Map<number, () => void>();

  request(callback: () => void): number {
    const handle = this.next++;
    this.waiting.set(handle, callback);
    return handle;
  }

  cancel(handle: number): void {
    this.waiting.delete(handle);
  }

  /** How many frames have been asked for and not come yet. */
  get pending(): number {
    return this.waiting.size;
  }

  /** The next frame: every callback asked for before it runs; those asked for meanwhile wait for the one after. */
  frame(): void {
    const due = [...this.waiting.values()];
    this.waiting.clear();
    due.forEach((callback) => callback());
  }
}

function setup() {
  const frames = new FakeFrames();
  const draw = vi.fn();
  return { frames, draw, scheduler: new RenderScheduler(draw, frames) };
}

describe('RenderScheduler', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws nothing until something asks', () => {
    const { frames, draw } = setup();

    frames.frame();

    expect(frames.pending).toBe(0);
    expect(draw).not.toHaveBeenCalled();
  });

  it('draws once on the next frame, however often it was asked before it', () => {
    const { frames, draw, scheduler } = setup();

    scheduler.request();
    scheduler.request();
    scheduler.request();
    expect(draw).not.toHaveBeenCalled();
    expect(frames.pending).toBe(1);

    frames.frame();
    expect(draw).toHaveBeenCalledTimes(1);

    frames.frame();
    expect(draw).toHaveBeenCalledTimes(1); // nothing changed since: no frame was asked for
  });

  it('draws again on a later frame when asked again after drawing', () => {
    const { frames, draw, scheduler } = setup();

    scheduler.request();
    frames.frame();
    scheduler.request();
    frames.frame();

    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('keeps drawing frame after frame while an animation runs, and stops when it is over', () => {
    const { frames, draw, scheduler } = setup();
    let stepsLeft = 3;
    const step = vi.fn(() => --stepsLeft > 0);

    scheduler.animate(step);
    expect(scheduler.animating).toBe(true);
    for (let i = 0; i < 5; i++) {
      frames.frame();
    }

    expect(step).toHaveBeenCalledTimes(3);
    // The last step is drawn too: what it cleared away must leave the screen.
    expect(draw).toHaveBeenCalledTimes(3);
    expect(scheduler.animating).toBe(false);
    expect(frames.pending).toBe(0);
  });

  it('steps an animation before drawing the frame', () => {
    const { frames, draw, scheduler } = setup();
    const order: string[] = [];
    draw.mockImplementation(() => order.push('draw'));

    scheduler.animate(() => {
      order.push('step');
      return false;
    });
    frames.frame();

    expect(order).toEqual(['step', 'draw']);
  });

  it('runs an animation started twice once per frame', () => {
    const { frames, scheduler } = setup();
    const step = vi.fn(() => true);

    scheduler.animate(step);
    scheduler.animate(step);
    frames.frame();

    expect(step).toHaveBeenCalledTimes(1);
  });

  it('draws once per frame while an animation runs and other changes ask too', () => {
    const { frames, draw, scheduler } = setup();

    scheduler.animate(() => true);
    scheduler.request();
    frames.frame();
    scheduler.request();
    frames.frame();

    expect(draw).toHaveBeenCalledTimes(2);
    expect(frames.pending).toBe(1);
  });

  it('keeps an animation going when drawing a frame fails', () => {
    const { frames, draw, scheduler } = setup();
    draw.mockImplementationOnce(() => {
      throw new Error('lost context');
    });

    scheduler.animate(() => true);
    expect(() => frames.frame()).toThrow('lost context');
    frames.frame();

    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('drops the waiting drawing and the animations once destroyed, and draws nothing after', () => {
    const { frames, draw, scheduler } = setup();
    const step = vi.fn(() => true);

    scheduler.animate(step);
    scheduler.destroy();
    expect(frames.pending).toBe(0);
    scheduler.request();
    scheduler.animate(step);
    frames.frame();

    expect(step).not.toHaveBeenCalled();
    expect(draw).not.toHaveBeenCalled();
    expect(frames.pending).toBe(0);
  });

  it("uses the browser's animation frames by default", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const draw = vi.fn();
    const scheduler = new RenderScheduler(draw);

    scheduler.request();
    scheduler.request();
    expect(callbacks).toHaveLength(1);
    callbacks[0](0);
    expect(draw).toHaveBeenCalledTimes(1);

    scheduler.request();
    scheduler.destroy();
    expect(cancel).toHaveBeenCalledWith(2);
  });
});
