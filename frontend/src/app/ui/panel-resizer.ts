import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';

/** How far one arrow key press moves the edge, in pixels. */
const KEY_STEP = 16;

/**
 * A drag handle on the inner edge of a side panel that changes the panel's width. {@code side} is where the panel is:
 * dragging away from it makes the panel wider. Arrow keys move the edge too, and a double click restores the default.
 */
@Component({
  selector: 'app-panel-resizer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styles: `
    :host {
      flex: 0 0 5px;
      cursor: col-resize;
      background: #ffffff10;
      touch-action: none;
      transition: background 0.15s;
    }
    :host(:hover),
    :host(:focus-visible),
    :host(.dragging) {
      background: var(--accent);
      outline: none;
    }
  `,
  host: {
    role: 'separator',
    tabindex: '0',
    'aria-orientation': 'vertical',
    '[attr.aria-label]': 'label()',
    '[attr.aria-valuenow]': 'width()',
    '[attr.aria-valuemin]': 'min()',
    '[attr.aria-valuemax]': 'max()',
    title: 'Drag to resize, double-click for the default width',
    '[class.dragging]': 'dragging()',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'end($event)',
    '(pointercancel)': 'end($event)',
    '(dblclick)': 'width.set(defaultWidth())',
    '(keydown)': 'key($event)',
  },
})
export class PanelResizer {
  readonly width = model.required<number>();
  readonly side = input.required<'left' | 'right'>();
  readonly min = input(120);
  readonly max = input(600);
  readonly defaultWidth = input.required<number>();
  readonly label = input('Resize panel');

  protected readonly dragging = signal(false);
  private drag: { pointerId: number; startX: number; startWidth: number } | null = null;

  protected start(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.drag = { pointerId: event.pointerId, startX: event.clientX, startWidth: this.width() };
    this.dragging.set(true);
  }

  protected move(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - this.drag.startX;
    this.resize(this.drag.startWidth + (this.side() === 'left' ? dx : -dx));
  }

  protected end(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) {
      return;
    }
    this.drag = null;
    this.dragging.set(false);
  }

  protected key(event: KeyboardEvent): void {
    const grow = this.side() === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = this.side() === 'left' ? 'ArrowLeft' : 'ArrowRight';
    if (event.key === grow || event.key === shrink) {
      event.preventDefault();
      this.resize(this.width() + (event.key === grow ? KEY_STEP : -KEY_STEP));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.resize(event.key === 'Home' ? this.min() : this.max());
    }
  }

  private resize(width: number): void {
    this.width.set(Math.round(Math.min(this.max(), Math.max(this.min(), width))));
  }
}
