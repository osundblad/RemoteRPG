/** Asks for animation frames: the browser's requestAnimationFrame, or a stand-in in tests. */
export interface FrameRequester {
  /** Calls {@code callback} before the next repaint; returns a handle for {@link cancel}. */
  request(callback: () => void): number;

  cancel(handle: number): void;
}

const browserFrames: FrameRequester = {
  request: (callback) => requestAnimationFrame(() => callback()),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/**
 * Draws the board only when something on it changed, at most once per animation frame, instead of 60 times a second
 * for as long as the board is open. Whatever changes what is drawn asks with {@link request}; any number of asks
 * before the next frame make one drawing. An animation (a ping's rings) gets a frame after frame through
 * {@link animate} until it is over.
 */
export class RenderScheduler {
  private frame: number | null = null;
  /** The animations running: each is stepped every frame until it says it is over. */
  private readonly animations = new Set<() => boolean>();
  private destroyed = false;

  /**
   * @param draw draws the whole board (Pixi's {@code app.render()})
   * @param frames where the frames come from
   */
  constructor(
    private readonly draw: () => void,
    private readonly frames: FrameRequester = browserFrames,
  ) {}

  /** Draws the board on the next frame. */
  request(): void {
    if (this.frame !== null || this.destroyed) {
      return;
    }
    this.frame = this.frames.request(() => this.onFrame());
  }

  /**
   * Steps {@code step} every frame, before drawing, for as long as it returns true (the animation is still running).
   * Starting one that is already running changes nothing.
   */
  animate(step: () => boolean): void {
    if (this.destroyed) {
      return;
    }
    this.animations.add(step);
    this.request();
  }

  /** Whether an animation is running, so the board is drawn every frame. */
  get animating(): boolean {
    return this.animations.size > 0;
  }

  /** Stops for good, as the board is destroyed: a drawing waiting for its frame is dropped. */
  destroy(): void {
    this.destroyed = true;
    this.animations.clear();
    if (this.frame !== null) {
      this.frames.cancel(this.frame);
      this.frame = null;
    }
  }

  private onFrame(): void {
    this.frame = null;
    if (this.destroyed) {
      return;
    }
    try {
      for (const step of [...this.animations]) {
        if (!step()) {
          this.animations.delete(step);
        }
      }
      this.draw();
    } finally {
      if (this.animations.size > 0) {
        this.request();
      }
    }
  }
}
