import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ObjectRenderer, PreviewFrame } from './object-renderer';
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
 * sample token on it is dragged, or moved with the arrow keys.
 */
@Component({
  selector: 'app-object-preview',
  template: `<canvas
    #canvas
    [attr.role]="token() ? 'application' : 'img'"
    [attr.tabindex]="token() ? 0 : null"
    [attr.aria-label]="label()"
    [class.movable]="token()"
    [class.grab]="near() || dragging()"
    [width]="size()"
    [height]="size()"
    (pointerdown)="down($event)"
    (pointermove)="move($event)"
    (pointerup)="up($event)"
    (pointercancel)="up($event)"
    (pointerleave)="near.set(false)"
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
    /* A finger drags the token, rather than scrolling the page. */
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
  /** How far it is zoomed in: 1, or 2 for twice as close (for generators that show a few squares at least). */
  readonly zoom = input(1);
  /** The part of its plan shown, rather than the object fitted into the preview. */
  readonly frame = input<PreviewFrame | null>(null);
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
      const zoom = this.zoom();
      this.renderer.preview(canvas, item, zoom, this.frame(), this.token());
      // Drawn again once the generator has loaded what it draws with, unless another item is shown by then. What could
      // not be loaded stays left out of the preview; a download says so.
      this.renderer.ready(item)?.then(
        () => {
          if (this.item() === item) {
            this.renderer.preview(canvas, item, zoom, this.frame(), this.token());
          }
        },
        () => undefined,
      );
    });
  }

  protected down(event: PointerEvent): void {
    const hold = this.fromToken(event);
    if (event.button !== 0 || !hold || !isOn(hold)) {
      return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.drag = { pointerId: event.pointerId, hold };
    this.dragging.set(true);
  }

  protected move(event: PointerEvent): void {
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
    if (this.drag && this.drag.pointerId === event.pointerId) {
      this.drag = null;
      this.dragging.set(false);
    }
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
