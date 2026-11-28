import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from '../ui/icon';
import { fitInViewport } from '../ui/viewport';

/**
 * A window over the board with a hand-drawn picture of the map (see {@code PixiBoard.sketch}): drag it by its title,
 * draw it anew with other options with Options, save the picture as a PNG file with Download, or put it on the
 * clipboard with Copy.
 */
@Component({
  selector: 'app-sketch-window',
  imports: [Icon],
  host: { '(window:resize)': 'onResize()' },
  template: `
    <div
      #window
      class="window floating"
      role="dialog"
      aria-label="Hand-drawn picture of the map"
      [style.left.px]="x()"
      [style.top.px]="y()"
    >
      <div class="titlebar" (pointerdown)="startDrag($event)">
        <span class="name ellipsis">{{ name() }}</span>
        <button type="button" (click)="optionsRequested.emit()">Options</button>
        <a class="button" [href]="url()" [download]="fileName()">Download</a>
        @if (canCopy) {
          <button type="button" (click)="copy()">{{ copied() ? 'Copied' : 'Copy' }}</button>
        }
        <button
          type="button"
          class="icon close"
          aria-label="Close the picture"
          title="Close the picture"
          (click)="closed.emit()"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </div>
      <img class="picture" [src]="url()" [alt]="'Hand-drawn picture of ' + name()" />
    </div>
  `,
  styles: `
    .window {
      position: fixed;
      z-index: 60;
      display: flex;
      flex-direction: column;
      max-width: 85vw;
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
    .titlebar a,
    .titlebar button {
      cursor: pointer;
    }
    /* A link that saves the file, looking like the buttons beside it. */
    a.button {
      color: inherit;
      text-decoration: none;
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: var(--space-sm) var(--space-md);
    }
    a.button:hover {
      border-color: var(--accent);
    }
    .picture {
      display: block;
      max-width: 85vw;
      max-height: 75vh;
      object-fit: contain;
      border-radius: 0 0 var(--radius) var(--radius);
    }
  `,
})
export class SketchWindow {
  /** The picture, as a PNG file. */
  readonly picture = input.required<Blob>();
  /** The map's name: the window's title and the file's name. */
  readonly name = input.required<string>();
  readonly closed = output<void>();
  /** Options was pressed: ask what to draw again, and draw the same view anew. */
  readonly optionsRequested = output<void>();

  /** Whether the browser lets a page put a picture on the clipboard. */
  protected readonly canCopy =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
  /** Set once the picture is on the clipboard, until it is copied again. */
  protected readonly copied = signal(false);
  protected readonly x = signal(80);
  protected readonly y = signal(80);
  /** Where the picture is shown and downloaded from; let go of with the window, or when another picture comes. */
  protected readonly url = computed(() => {
    this.revoke();
    this.current = URL.createObjectURL(this.picture());
    return this.current;
  });
  /** The file's name: the map's name, without what file names may not hold. */
  protected readonly fileName = computed(
    () =>
      `${
        this.name()
          .replace(/[\\/:*?"<>|]+/g, ' ')
          .trim() || 'Map'
      } (hand-drawn).png`,
  );

  private current: string | null = null;
  /** The pointer dragging the title bar, and where it holds the window; null when the window is not dragged. */
  private drag: { pointerId: number; x: number; y: number } | null = null;
  private readonly window = viewChild.required<ElementRef<HTMLElement>>('window');

  constructor() {
    afterNextRender(() => this.moveTo(this.x(), this.y()));
    inject(DestroyRef).onDestroy(() => {
      this.endDrag();
      this.revoke();
    });
  }

  /** Lets go of the picture's URL, if there is one. */
  private revoke(): void {
    if (this.current) {
      URL.revokeObjectURL(this.current);
      this.current = null;
    }
  }

  /** Puts the picture on the clipboard, as a PNG. */
  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.picture() })]);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  /** Starts dragging the window by its title bar, unless the press is on one of its buttons. */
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

  private readonly onDragMove = (event: PointerEvent): void => {
    if (this.drag?.pointerId === event.pointerId) {
      this.moveTo(event.clientX - this.drag.x, event.clientY - this.drag.y);
    }
  };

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

  /** The browser window changed size: keeps the picture's window inside it. */
  protected onResize(): void {
    this.moveTo(this.x(), this.y());
  }

  /** Moves the window as close to (x, y) as it can be while staying inside the browser window. */
  private moveTo(x: number, y: number): void {
    const { width, height } = this.window().nativeElement.getBoundingClientRect();
    const fitted = fitInViewport(x, y, width, height);
    this.x.set(fitted.x);
    this.y.set(fitted.y);
  }
}
