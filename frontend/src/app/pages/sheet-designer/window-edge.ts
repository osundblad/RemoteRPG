import { signal } from '@angular/core';
import { MAX_FIXED_WIDTH } from '../../core/sheet-layout';

/** How wide the sheet window opens, which the Full sheet tab draws it at until its edge is dragged. */
export const WINDOW_WIDTH = 960;
/** How narrow the sheet window gets. */
export const MIN_WINDOW_WIDTH = 280;

/**
 * The right edge of the sheet window the Full sheet tab draws: dragged, or moved with the arrow keys, the sheet is drawn
 * as a window that wide shows it, from {@link MIN_WINDOW_WIDTH} to as wide as the work area has room for.
 */
export class SheetWindowEdge {
  readonly min = MIN_WINDOW_WIDTH;
  /** How wide the Full sheet tab draws the sheet: the sheet window's width, dragged by its edge. */
  readonly width = signal(WINDOW_WIDTH);
  /** As wide as the work area has room for, as a window cannot be wider than the screen. */
  readonly max = signal(MAX_FIXED_WIDTH);
  /** The edge being dragged: where the pointer and the width were when it was pressed. */
  private drag: { x: number; width: number } | null = null;

  /** {@code room}: the room the work area has for the sheet. */
  constructor(private readonly room: () => number) {}

  /** A double-click on the edge: the width the window opens at. */
  reset(): void {
    this.width.set(WINDOW_WIDTH);
  }

  start(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    (event.currentTarget as HTMLElement).classList.add('active');
    this.drag = { x: event.clientX, width: this.width() };
  }

  /**
   * The sheet is centered, so it grows on both sides: twice what the pointer moved keeps the edge under the pointer.
   */
  move(event: PointerEvent): void {
    if (this.drag) {
      this.width.set(this.within(this.drag.width + 2 * (event.clientX - this.drag.x)));
    }
  }

  end(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).classList.remove('active');
    this.drag = null;
  }

  /** The left and right arrows narrow and widen the window by 20 pixels (100 with Shift); Home sets the width it opens at. */
  key(event: KeyboardEvent): void {
    const step = event.shiftKey ? 100 : 20;
    const by: Record<string, number> = { ArrowLeft: -step, ArrowRight: step };
    if (event.key in by) {
      this.width.set(this.within(this.width() + by[event.key]));
    } else if (event.key === 'Home') {
      this.width.set(this.within(WINDOW_WIDTH));
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /** A width for the sheet window within what a window can be and the work area has room for. */
  private within(px: number): number {
    const most = Math.max(MIN_WINDOW_WIDTH, this.room());
    this.max.set(most);
    return Math.round(Math.min(Math.max(px, MIN_WINDOW_WIDTH), most));
  }
}
