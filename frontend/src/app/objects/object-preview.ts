import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ObjectRenderer, PreviewFrame } from './object-renderer';
import { FITTED, PanZoom, View } from '../ui/pan-zoom';
import { Point2 } from '../board/pinch';
import { SetItem, specOf } from './objects-archive';
import { TOKEN_RADIUS } from './sample-token';
import { Point } from './shapes';

/** How far one arrow key press moves the sample token, in squares. */
const KEY_STEP = 0.25;

/** Which way each arrow key moves the sample token. */
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/**
 * A generated object drawn into a square canvas, over the board's squares: the big preview, and the thumbnails. A
 * sample token on it is dragged, or moved with the arrow keys. The big preview zooms and moves as the generators'
 * boards do ({@link PanZoom}), and a left drag that does not take the token moves it round too.
 */
@Component({
  selector: 'app-object-preview',
  host: {
    '(window:keydown)': 'onSpace($event, true)',
    '(window:keyup)': 'onSpace($event, false)',
    '(window:blur)': 'panZoom.blur()',
  },
  template: `<canvas
    #canvas
    [attr.role]="token() ? 'application' : 'img'"
    [attr.tabindex]="token() ? 0 : null"
    [attr.aria-label]="label()"
    [attr.title]="zoomable() ? hint : null"
    [class.movable]="token() || zoomable()"
    [class.grab]="near() || dragging()"
    [style.cursor]="cursor()"
    [width]="size()"
    [height]="size()"
    (pointerdown)="down($event)"
    (pointermove)="move($event)"
    (pointerup)="up($event)"
    (pointercancel)="up($event)"
    (pointerenter)="panZoom.hover(true)"
    (pointerleave)="near.set(false); panZoom.hover(false)"
    (wheel)="wheel($event)"
    (contextmenu)="onContextMenu($event)"
    (keydown)="key($event)"
  ></canvas>`,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
    }
    canvas {
      max-width: 100%;
      border-radius: var(--radius-sm);
      /* The ground the object is drawn on, a drawing color like the object's own rather than a surface of the page. */
      background: #2b2d26;
    }
    /* A finger drags the token or moves the picture round, rather than scrolling the page. */
    .movable {
      touch-action: none;
    }
    .grab {
      cursor: grab;
    }
  `,
})
export class ObjectPreview {
  readonly item = input.required<SetItem>();
  /** Pixels across. */
  readonly size = input(360);
  /** The part of its plan shown, rather than the object fitted into the preview. */
  readonly frame = input<PreviewFrame | null>(null);
  /** Whether it zooms and moves round, the {@link view} changed: the big preview, not the thumbnails. */
  readonly zoomable = input(false);
  /** How it is zoomed and moved, in its own pixels; its owner shows the {@link frame} to match. */
  readonly view = model<View>(FITTED);
  /** Where a sample token is, in squares from the object's middle; null for none. Only with a frame. */
  readonly token = input<Point | null>(null);
  /** Where the sample token was moved to. */
  readonly tokenMoved = output<Point>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly renderer = inject(ObjectRenderer);

  /** Whether the pointer is over the sample token. */
  protected readonly near = signal(false);
  protected readonly dragging = signal(false);
  /** The drag under way: its pointer, and where it holds the token, from the token's middle. */
  private drag: { pointerId: number; hold: Point } | null = null;
  /** Its zooming and moving round, with the wheel, a pinch and drags. */
  protected readonly panZoom = new PanZoom(this.view, () => this.size());
  protected readonly hint =
    'Scroll or pinch to zoom in, up to six times the size; drag to move round';
  /** A hand while it can be moved round, a closed one while it is; the token's own over the token. */
  protected readonly cursor = computed(() =>
    !this.zoomable() ? null : this.panZoom.panning() || this.dragging() ? 'grabbing' : 'grab',
  );

  protected readonly label = computed(() => {
    const spec = specOf(this.item());
    const label = `${spec.name}, ${spec.width} by ${spec.height} squares`;
    return this.token()
      ? `${label}, with a sample PC: drag it, or move it with the arrow keys`
      : label;
  });

  constructor() {
    afterRenderEffect(() => {
      const canvas = this.canvas().nativeElement;
      const item = this.item();
      this.renderer.preview(canvas, item, this.frame(), this.token());
      // Drawn again once the generator has loaded what it draws with, unless another item is shown by then. What could
      // not be loaded stays left out of the preview; a download says so.
      this.renderer.ready(item)?.then(
        () => {
          if (this.item() === item) {
            this.renderer.preview(canvas, item, this.frame(), this.token());
          }
        },
        () => undefined,
      );
    });
  }

  protected down(event: PointerEvent): void {
    const zoomable = this.zoomable();
    if (zoomable && this.panZoom.down(event, this.canvasPoint(event))) {
      this.endDrag();
      this.capture(event);
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const hold = this.fromToken(event);
    if (hold && isOn(hold)) {
      this.capture(event);
      this.drag = { pointerId: event.pointerId, hold };
      this.dragging.set(true);
    } else if (zoomable) {
      // Nothing else takes the left button here: it moves the picture round.
      this.capture(event);
      this.panZoom.grab(this.canvasPoint(event));
    }
  }

  protected move(event: PointerEvent): void {
    if (this.zoomable() && this.panZoom.move(event, this.canvasPoint(event))) {
      return;
    }
    const at = this.fromToken(event);
    const token = this.token();
    if (!at || !token) {
      return;
    }
    if (this.drag && this.drag.pointerId === event.pointerId) {
      const { hold } = this.drag;
      this.tokenMoved.emit({ x: token.x + at.x - hold.x, y: token.y + at.y - hold.y });
    } else {
      this.near.set(isOn(at));
    }
  }

  protected up(event: PointerEvent): void {
    this.panZoom.up(event);
    if (this.drag && this.drag.pointerId === event.pointerId) {
      this.endDrag();
    }
  }

  /**
   * The mouse wheel zooms the big preview round the pointer; where it is zoomed as far as it goes, and over the
   * thumbnails, the page scrolls on.
   */
  protected wheel(event: WheelEvent): void {
    if (this.zoomable()) {
      this.panZoom.wheel(event, this.canvasPoint(event));
    }
  }

  /**
   * Space held over the big preview moves it round with the left button, over the sample PC too. (A handler, not an
   * expression in the binding: one that came to false would keep every key from the page.)
   */
  protected onSpace(event: KeyboardEvent, down: boolean): void {
    if (this.zoomable()) {
      this.panZoom.key(event, down);
    }
  }

  /** The big preview has no menu of its own: the right button moves it round. */
  protected onContextMenu(event: Event): void {
    if (this.zoomable()) {
      event.preventDefault();
    }
  }

  private endDrag(): void {
    this.drag = null;
    this.dragging.set(false);
  }

  /** The drag goes on, and ends, even when the pointer leaves the canvas. */
  private capture(event: PointerEvent): void {
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
  }

  /** The pointer's place on the canvas, in its own pixels. */
  private canvasPoint(event: MouseEvent): Point2 {
    const box = this.canvas().nativeElement.getBoundingClientRect();
    const scale = box.width > 0 ? this.size() / box.width : 1;
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
  }

  protected key(event: KeyboardEvent): void {
    const token = this.token();
    const way = ARROWS[event.key];
    if (token && way) {
      event.preventDefault();
      this.tokenMoved.emit({ x: token.x + way.x * KEY_STEP, y: token.y + way.y * KEY_STEP });
    }
  }

  /** Where the pointer is from the sample token's middle, in squares; null without one. */
  private fromToken(event: PointerEvent): Point | null {
    const token = this.token();
    const frame = this.frame();
    const box = this.canvas().nativeElement.getBoundingClientRect();
    if (!token || !frame || box.width === 0) {
      return null;
    }
    const square = box.width / frame.squares;
    return {
      x: (event.clientX - box.left) / square + frame.left - frame.x - token.x,
      y: (event.clientY - box.top) / square + frame.top - frame.y - token.y,
    };
  }
}

/** Whether a point, from the token's middle, is on it: a little more than it, so it is easily taken. */
function isOn(at: Point): boolean {
  return Math.hypot(at.x, at.y) <= TOKEN_RADIUS * 1.3;
}
