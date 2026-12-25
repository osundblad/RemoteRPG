import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { fingers } from '../board/pinch';
import type { Point } from '../core/point';
import { KeptToken } from './token-batch';
import {
  Circle,
  clampedCircle,
  Frame,
  pictureAt,
  shownAt,
  wheeledCircle,
  zoomedCircle,
} from './token-frame';
import { colorAt, Source, TokenLook } from './token-rendering';

/** How far from the canvas's edges the circle stays, as a share of its shorter side: the picture round it shows. */
const FRAME_SHARE = 0.36;
/** How far the pointer goes, in pixels, before a press is a drag rather than a click. */
const DRAG_FROM = 4;
/** How soon after a click, in milliseconds, and how near it, in pixels, another makes it a double-click. */
const DOUBLE_CLICK = { within: 400, near: 8 };
/** How much a press of + or − zooms. */
export const ZOOM_STEP = 1.1;
/** The radius of a kept token's numbered badge, in pixels. */
const BADGE_RADIUS = 11;
/** How far the arms of the crosshair reach that the arrow keys move, in pixels. */
const CROSSHAIR = 12;
/** The canvas's size where the browser cannot tell it (before it is laid out). */
const DEFAULT_SIDES = { width: 480, height: 440 };

/**
 * Where a token is placed: a circle that stays where it is, with the picture behind it to drag and zoom, dimmed outside
 * the circle. The tokens already kept of the picture are thin rings on it, each with its number to click. A
 * double-click brings a spot to the middle; a click alone does nothing, as it is easily made by mistake.
 *
 * While {@link picking}, a click takes the picture's color there instead. The picture can still be moved and zoomed to
 * get at a small spot; that is only to look, and the token is as it was placed when picking ends.
 */
@Component({
  selector: 'app-token-editor',
  host: { '(document:keydown.escape)': 'stopPicking()' },
  template: `
    <canvas
      #canvas
      tabindex="0"
      role="application"
      [attr.aria-label]="
        picking()
          ? 'Taking a color from the picture: arrow keys move the crosshair, Enter takes the color, Escape cancels'
          : 'Placing ' +
            name() +
            ': arrow keys move the picture, plus and minus zoom it, I takes a color from it, Enter is Done'
      "
      [title]="
        picking()
          ? 'Click to take the color'
          : 'Drag to move the picture, scroll or pinch to zoom, double-click to center a spot'
      "
      [class.picking]="picking()"
      [class.dragging]="dragging()"
      (wheel)="wheel($event)"
      (pointerdown)="down($event)"
      (pointermove)="moved($event)"
      (pointerup)="up($event)"
      (pointercancel)="cancel($event)"
      (pointerleave)="left()"
      (keydown)="key($event)"
    ></canvas>
  `,
  styles: `
    :host {
      display: block;
      /* What a window has left beside the page's heading, a message, and the buttons below. */
      height: clamp(16rem, calc(100vh - 26rem), 44rem);
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel-sunken);
      cursor: grab;
      touch-action: none;
      user-select: none;
    }
    .picking {
      cursor: crosshair;
    }
    .dragging {
      cursor: grabbing;
    }
  `,
})
export class TokenEditor {
  readonly source = input.required<Source | null>();
  readonly circle = input.required<Circle>();
  /** The other tokens kept of the picture. */
  readonly others = input<readonly KeptToken[]>([]);
  readonly look = input.required<TokenLook>();
  /** The color behind the picture; null for none. */
  readonly behind = input<string | null>(null);
  readonly name = input('');

  /** Whether the next click takes a color from the picture. */
  readonly picking = model(false);

  readonly circleChange = output<Circle>();
  /** A color was taken from the picture. */
  readonly picked = output<string>();
  /** A click that was to take a color was beside the picture, or where it is see-through. */
  readonly missed = output();
  /** The badge of a kept token was clicked, by the token's id. */
  readonly opened = output<number>();
  /** Enter: Done, and on to the next picture when there is one; with Shift only Done. */
  readonly done = output<{ goOn: boolean }>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  /** The canvas's size in the page's pixels. */
  private readonly sides = signal(DEFAULT_SIDES);
  protected readonly dragging = signal(false);
  /** The pointers on the canvas, by id, where they are; two fingers pinch. */
  private readonly pointers = new Map<number, Point>();
  /** Where the press began, until it has gone far enough to be a drag; null when it is not a click any more. */
  private pressed: Point | null = null;
  /** The click before, for the next to make a double-click of; null when it did something, or there was none. */
  private clicked: { at: Point; when: number } | null = null;
  private pinch: { distance: number; r: number; at: Point } | null = null;

  /** Where the pointer is over the canvas; null when it is elsewhere, or a finger. */
  private hover: Point | null = null;
  /** Where the picture was moved or zoomed to while picking, only to look; null while it is as placed. */
  private readonly looking = linkedSignal<boolean, Circle | null>({
    source: this.picking,
    computation: () => null,
  });
  /** The circle as it is shown. */
  private readonly shown = computed(() => this.looking() ?? this.circle());
  /** Where a color would be taken: under the pointer, or at the crosshair the arrow keys move, which is drawn. */
  private readonly aim = linkedSignal<boolean, { at: Point; drawn: boolean } | null>({
    source: this.picking,
    computation: (picking) => (picking ? untracked(() => this.firstAim()) : null),
  });
  /** The color there, shown behind the picture before it is taken. */
  private readonly aimed = computed(() => {
    const aim = this.aim();
    return aim && this.colorUnder(aim.at);
  });

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      const measure = () => {
        if (canvas.clientWidth && canvas.clientHeight) {
          this.sides.set({ width: canvas.clientWidth, height: canvas.clientHeight });
        }
      };
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(canvas);
        destroyed.onDestroy(() => observer.disconnect());
      }
    });
    afterRenderEffect(() => this.draw());
  }

  /** Puts the keyboard on the picture, so that the arrows and Enter work at once. */
  focus(): void {
    this.canvas().nativeElement.focus({ preventScroll: true });
  }

  /** Zooms round the middle of the circle: in with a {@code factor} above 1. */
  zoom(factor: number): void {
    this.change((circle, source) => zoomedCircle(circle, circle, circle.r / factor, source));
  }

  /** Leaves the picture's colors alone again, with the keyboard back on the picture. */
  protected stopPicking(): void {
    if (this.picking()) {
      this.picking.set(false);
      this.focus();
    }
  }

  private firstAim(): { at: Point; drawn: boolean } {
    return this.hover ? { at: this.hover, drawn: false } : { at: this.frame(), drawn: true };
  }

  private colorUnder(at: Point): string | null {
    const source = this.source();
    return source && colorAt(source, pictureAt(this.shown(), this.frame(), at));
  }

  private take(at: Point): void {
    const color = this.colorUnder(at);
    if (color) {
      this.picking.set(false);
      this.picked.emit(color);
    } else {
      this.missed.emit();
    }
  }

  private frame(): Frame {
    const { width, height } = this.sides();
    return { x: width / 2, y: height / 2, radius: Math.min(width, height) * FRAME_SHARE };
  }

  private change(next: (circle: Circle, source: Source) => Circle): void {
    const source = this.source();
    if (source && this.picking()) {
      this.looking.set(clampedCircle(next(this.shown(), source), source));
    } else if (source) {
      this.circleChange.emit(next(this.circle(), source));
    }
  }

  /** Where on the canvas a pointer is, in the page's pixels. */
  private at(event: MouseEvent): Point {
    const box = this.canvas().nativeElement.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    const at = this.at(event);
    this.change((circle, source) =>
      wheeledCircle(circle, pictureAt(circle, this.frame(), at), event.deltaY, source),
    );
  }

  protected down(event: PointerEvent): void {
    const at = this.at(event);
    this.canvas().nativeElement.setPointerCapture?.(event.pointerId);
    this.pointers.set(event.pointerId, at);
    if (this.pointers.size === 1) {
      this.pressed = at;
    } else {
      this.pressed = null;
      this.startPinch();
    }
  }

  protected moved(event: PointerEvent): void {
    const at = this.at(event);
    if (event.pointerType !== 'touch') {
      this.hover = at;
      if (this.picking()) {
        this.aim.set({ at, drawn: false });
      }
    }
    const from = this.pointers.get(event.pointerId);
    if (!from) {
      return;
    }
    if (this.pressed && Math.hypot(at.x - this.pressed.x, at.y - this.pressed.y) < DRAG_FROM) {
      return;
    }
    this.pressed = null;
    this.clicked = null;
    this.pointers.set(event.pointerId, at);
    const frame = this.frame();
    if (this.pinch) {
      this.followPinch(frame);
      return;
    }
    this.dragging.set(true);
    this.shift(at.x - from.x, at.y - from.y);
  }

  protected up(event: PointerEvent): void {
    const click = this.pressed;
    this.cancel(event);
    if (click && event.button === 0) {
      if (this.picking()) {
        this.take(click);
      } else {
        this.click(click, event.timeStamp);
      }
    }
  }

  /** The pointer left the canvas: no color is shown that a click would not take. */
  protected left(): void {
    this.hover = null;
    if (this.aim()?.drawn === false) {
      this.aim.set(null);
    }
  }

  protected cancel(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    this.pinch = null;
    this.pressed = null;
    if (!this.pointers.size) {
      this.dragging.set(false);
    }
  }

  protected key(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (this.picking() && this.pickingKey(event)) {
      event.preventDefault();
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case 'ArrowLeft':
        this.shift(-step, 0);
        break;
      case 'ArrowRight':
        this.shift(step, 0);
        break;
      case 'ArrowUp':
        this.shift(0, -step);
        break;
      case 'ArrowDown':
        this.shift(0, step);
        break;
      case '+':
      case '=':
        this.zoom(ZOOM_STEP);
        break;
      case '-':
      case '_':
        this.zoom(1 / ZOOM_STEP);
        break;
      case 'i':
      case 'I':
        if (!event.repeat) {
          this.picking.update((on) => !on);
        }
        break;
      case 'Enter':
        // Held down, Enter would keep a token of every picture there is.
        if (!event.repeat) {
          this.done.emit({ goOn: !event.shiftKey });
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** What a key does while a color is picked, where it is something else than while placing; whether it was one. */
  private pickingKey(event: KeyboardEvent): boolean {
    const step = event.shiftKey ? 10 : 1;
    const steps: Record<string, readonly [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const { at } = this.aim() ?? this.firstAim();
    if (event.key in steps) {
      const { width, height } = this.sides();
      const [dx, dy] = steps[event.key];
      this.aim.set({
        at: {
          x: Math.max(0, Math.min(width, at.x + dx)),
          y: Math.max(0, Math.min(height, at.y + dy)),
        },
        drawn: true,
      });
      return true;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (!event.repeat) {
        this.take(at);
      }
      return true;
    }
    return false;
  }

  /** Moves the picture on the screen. */
  private shift(dx: number, dy: number): void {
    const scale = this.shown().r / this.frame().radius;
    this.change((c) => ({ x: c.x - dx * scale, y: c.y - dy * scale, r: c.r }));
  }

  /**
   * Opens the kept token whose badge was clicked; a second click soon after one brings the spot to the middle of the
   * circle. Counted here rather than by the browser's own event, which would take the click that took a color for the
   * first of two.
   */
  private click(at: Point, when: number): void {
    const before = this.clicked;
    this.clicked = null;
    const badge = this.others().find((token) => {
      const spot = this.badgeAt(token);
      return Math.hypot(at.x - spot.x, at.y - spot.y) <= BADGE_RADIUS;
    });
    if (badge) {
      this.opened.emit(badge.id);
    } else if (
      !before ||
      when - before.when > DOUBLE_CLICK.within ||
      Math.hypot(at.x - before.at.x, at.y - before.at.y) > DOUBLE_CLICK.near
    ) {
      this.clicked = { at, when };
    } else {
      this.change((circle) => ({ ...pictureAt(circle, this.frame(), at), r: circle.r }));
    }
  }

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()];
    const { distance, middle } = fingers(a, b);
    const circle = this.shown();
    this.pinch = { distance, r: circle.r, at: pictureAt(circle, this.frame(), middle) };
  }

  /** The point that was between the fingers stays between them, so moving them together moves the picture. */
  private followPinch(frame: Frame): void {
    const [a, b] = [...this.pointers.values()];
    const { distance, middle } = fingers(a, b);
    const { at, r, distance: began } = this.pinch!;
    this.change((circle, source) => {
      const next = zoomedCircle(circle, at, distance > 0 ? (r * began) / distance : r, source);
      const under = pictureAt(next, frame, middle);
      return { x: next.x + at.x - under.x, y: next.y + at.y - under.y, r: next.r };
    });
  }

  /** Where a kept token's badge is: at the top right of its ring. */
  private badgeAt(token: KeptToken): Point {
    const circle = this.circle();
    const frame = this.frame();
    const middle = shownAt(circle, frame, token.circle);
    const radius = (token.circle.r * frame.radius) / circle.r;
    return { x: middle.x + radius * Math.SQRT1_2, y: middle.y - radius * Math.SQRT1_2 };
  }

  private draw(): void {
    const canvas = this.canvas().nativeElement;
    const { width, height } = this.sides();
    const source = this.source();
    const circle = this.shown();
    const look = this.look();
    const picking = this.picking();
    const others = picking ? [] : this.others();
    const behind = (picking && this.aimed()) || this.behind();
    const frame = this.frame();
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    const density = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    ctx.scale(density, density);
    const ring = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
    };

    ring(frame.x, frame.y, frame.radius);
    ctx.fillStyle = behind ?? checkered(ctx);
    ctx.fill();
    if (source) {
      const corner = shownAt(circle, frame, { x: 0, y: 0 });
      const scale = frame.radius / circle.r;
      ctx.drawImage(source.image, corner.x, corner.y, source.width * scale, source.height * scale);
    }
    if (!picking) {
      // What the token leaves out, dimmed; not while a color is picked, which is to be the one seen.
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.arc(frame.x, frame.y, frame.radius, 0, 2 * Math.PI, true);
      ctx.fillStyle = '#000000a0';
      ctx.fill();
    }

    for (const token of others) {
      const at = shownAt(circle, frame, token.circle);
      ring(at.x, at.y, (token.circle.r * frame.radius) / circle.r);
      outline(ctx);
    }
    const border = look.border * 2 * frame.radius;
    if (border > 0 && !picking) {
      ring(frame.x, frame.y, frame.radius - border / 2);
      ctx.lineWidth = border;
      ctx.strokeStyle = look.borderColor;
      ctx.stroke();
    } else {
      ring(frame.x, frame.y, frame.radius);
      outline(ctx);
    }
    const aim = this.aim();
    if (aim?.drawn) {
      const { x, y } = aim.at;
      ctx.beginPath();
      ctx.moveTo(x - CROSSHAIR, y);
      ctx.lineTo(x + CROSSHAIR, y);
      ctx.moveTo(x, y - CROSSHAIR);
      ctx.lineTo(x, y + CROSSHAIR);
      outline(ctx);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px system-ui, sans-serif';
    for (const token of others) {
      const at = this.badgeAt(token);
      ring(at.x, at.y, BADGE_RADIUS);
      ctx.fillStyle = '#16171c';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(token.number), at.x, at.y);
    }
  }
}

/** A thin white line on a dark one, to be seen on any picture. */
function outline(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#000000a0';
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

/** The checkerboard that stands for see-through, as in the color picker. */
function checkered(ctx: CanvasRenderingContext2D): CanvasPattern | string {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 16;
  const squares = tile.getContext('2d');
  if (!squares) {
    return '#9a9a9a';
  }
  squares.fillStyle = '#9a9a9a';
  squares.fillRect(0, 0, 16, 16);
  squares.fillStyle = '#d6d6d6';
  squares.fillRect(0, 0, 8, 8);
  squares.fillRect(8, 8, 8, 8);
  return ctx.createPattern(tile, 'repeat') ?? '#9a9a9a';
}
