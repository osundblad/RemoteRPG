import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Icon } from './icon';
import { fitInViewport } from './viewport';

/**
 * A window floating over the page (a note, a sheet, the hand-drawn picture of the map): a title bar with its name,
 * the actions given to it and a close button, then the window's content. It is dragged by its title bar, and kept
 * inside the browser window, also when that changes size, and when the window was resized by its corner (where its
 * styles let it be).
 *
 * The element itself is the window ({@code .window.floating}, fixed and laid out as a column), so the component using
 * it sizes it with its own styles. Elements marked {@code windowAction} go in the title bar, before the close button;
 * pressing them (or any button or link there) does not drag the window.
 *
 * Usage: {@code <app-floating-window [name]="note.title" closeLabel="Close note" (closed)="close()">
 * <button windowAction>Options</button> ...content... </app-floating-window>}.
 */
@Component({
  selector: 'app-floating-window',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'window floating',
    '[attr.role]': "label() ? 'dialog' : null",
    '[attr.aria-label]': 'label()',
    '[style.left.px]': 'x()',
    '[style.top.px]': 'y()',
    '[style.z-index]': 'zIndex()',
    '(window:resize)': 'keepInView()',
    '(pointerdown)': 'pressed()',
  },
  template: `
    <div class="titlebar" (pointerdown)="startDrag($event)">
      <span
        class="name ellipsis"
        [title]="nameTitle() ?? name()"
        (dblclick)="nameDoubleClicked.emit()"
        >{{ name() }}</span
      >
      <ng-content select="[windowAction]" />
      <button
        type="button"
        class="icon close"
        [attr.aria-label]="closeLabel()"
        [title]="closeLabel()"
        (click)="closed.emit()"
      >
        <app-icon name="close" [size]="16" />
      </button>
    </div>
    <ng-content />
  `,
  styles: `
    :host {
      position: fixed;
      display: flex;
      flex-direction: column;
    }
    .titlebar {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      background: var(--panel-strong);
      border-bottom: 1px solid var(--border-strong);
      border-radius: var(--radius) var(--radius) 0 0;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    .name {
      flex: 1;
      font-weight: 600;
    }
    .close {
      flex: none;
    }
  `,
})
export class FloatingWindow {
  /** The window's name, in its title bar. */
  readonly name = input.required<string>();
  /** The title bar name's tooltip, when it should say more than the name. */
  readonly nameTitle = input<string>();
  /** What the close button says to screen readers and as its tooltip. */
  readonly closeLabel = input.required<string>();
  /** The window's name for screen readers; with one it is a dialog to them. */
  readonly label = input<string>();
  /** Where the window starts, before it is moved inside the browser window. */
  readonly startX = input(80);
  readonly startY = input(80);
  /** Stacking order among the open windows, or null for the one of the styles. */
  readonly zIndex = input<number | null>(null);

  readonly closed = output<void>();
  /** The name in the title bar was double-clicked. */
  readonly nameDoubleClicked = output<void>();

  protected readonly x = signal(0);
  protected readonly y = signal(0);

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** The pointer dragging the title bar, and where it holds the window; null when the window is not dragged. */
  private drag: { pointerId: number; x: number; y: number } | null = null;

  constructor() {
    effect(() => {
      this.x.set(untracked(this.startX));
      this.y.set(untracked(this.startY));
    });
    afterNextRender(() => this.keepInView());
    inject(DestroyRef).onDestroy(() => {
      this.endDrag();
      document.removeEventListener('pointerup', this.onPressEnd);
    });
  }

  /**
   * Starts dragging the window by its title bar, unless the press is on one of its buttons. The page's pointer moves
   * are listened to only until the drag ends, so moving the mouse elsewhere does not wake the app up while a window is
   * merely open.
   */
  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as Element).closest('a, button')) {
      return;
    }
    event.preventDefault();
    this.endDrag();
    this.drag = {
      pointerId: event.pointerId,
      x: event.clientX - this.x(),
      y: event.clientY - this.y(),
    };
    document.addEventListener('pointermove', this.onDragMove);
    document.addEventListener('pointerup', this.onDragEnd);
    document.addEventListener('pointercancel', this.onDragEnd);
  }

  /** A press anywhere on the window may be the start of resizing it, which the browser does by itself. */
  protected pressed(): void {
    document.addEventListener('pointerup', this.onPressEnd, { once: true });
  }

  /** The window may have been made larger than there is room for where it is. */
  private readonly onPressEnd = (): void => this.keepInView();

  /** The pointer dragging the title bar moved: the window follows it. */
  private readonly onDragMove = (event: PointerEvent): void => {
    if (this.drag?.pointerId === event.pointerId) {
      this.moveTo(event.clientX - this.drag.x, event.clientY - this.drag.y);
    }
  };

  /** The pointer dragging the title bar was let go of (or the browser took it over). */
  private readonly onDragEnd = (event: PointerEvent): void => {
    if (this.drag?.pointerId === event.pointerId) {
      this.endDrag();
    }
  };

  /** Stops following the pointer, and listening to the page for it. */
  private endDrag(): void {
    this.drag = null;
    document.removeEventListener('pointermove', this.onDragMove);
    document.removeEventListener('pointerup', this.onDragEnd);
    document.removeEventListener('pointercancel', this.onDragEnd);
  }

  /** Moves the window back inside the browser window, if it is not (it opened there, or the browser shrank). */
  protected keepInView(): void {
    this.moveTo(this.x(), this.y());
  }

  /** Moves the window as close to (x, y) as it can be while staying inside the browser window. */
  private moveTo(x: number, y: number): void {
    const { width, height } = this.host.getBoundingClientRect();
    const fitted = fitInViewport(x, y, width, height);
    this.x.set(fitted.x);
    this.y.set(fitted.y);
  }
}
