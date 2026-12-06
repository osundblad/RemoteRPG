/** The part of Pixi's event features this needs: whether it follows the pointer's moves. */
export interface MoveFeature {
  move: boolean;
}

/**
 * Keeps the board's pointer moves to the canvas. Pixi follows the pointer over the whole page (it listens for moves on
 * the document) and finds what is under it by position alone, so over a window or panel lying on the map (the hit
 * point figure, a sheet, the side panel) a token beneath would still be hovered and show its tip. Pixi takes moves only
 * while the pointer is over the canvas itself, or while a press begun on the canvas is under way, so that a token
 * dragged over a panel still follows the pointer. Leaving the canvas, Pixi's own leave handling ends the hover.
 */
export class CanvasMoves {
  /** Whether the pointer is over the canvas, not over something lying on it or off it. */
  private over = false;
  /** The pointers pressed on the canvas and not yet released (several with fingers). */
  private readonly pressed = new Set<number>();

  constructor(
    private readonly canvas: HTMLElement,
    private readonly features: MoveFeature,
  ) {}

  /** Starts following the pointer onto and off the canvas, and the presses begun on it. */
  listen(): void {
    this.canvas.addEventListener('pointerover', this.onOver);
    this.canvas.addEventListener('pointerout', this.onOut);
    this.canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerup', this.onUp, { capture: true });
    window.addEventListener('pointercancel', this.onUp, { capture: true });
    this.update();
  }

  /** Stops listening, as the board is destroyed, and leaves Pixi following every move again. */
  destroy(): void {
    this.canvas.removeEventListener('pointerover', this.onOver);
    this.canvas.removeEventListener('pointerout', this.onOut);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointerup', this.onUp, { capture: true });
    window.removeEventListener('pointercancel', this.onUp, { capture: true });
    this.features.move = true;
  }

  private readonly onOver = (): void => {
    this.over = true;
    this.update();
  };

  private readonly onOut = (): void => {
    this.over = false;
    this.update();
  };

  private readonly onDown = (e: PointerEvent): void => {
    this.over = true;
    this.pressed.add(e.pointerId);
    this.update();
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (this.pressed.delete(e.pointerId)) {
      this.update();
    }
  };

  private update(): void {
    this.features.move = this.over || this.pressed.size > 0;
  }
}
