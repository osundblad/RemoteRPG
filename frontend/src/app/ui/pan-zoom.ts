import { computed, signal, WritableSignal } from '@angular/core';
import { fingers, PinchStart, pinchView, Point2 } from '../board/pinch';
import { wheelView } from '../board/pixi/view-maths';
import { isTyping } from '../board/typing';

/**
 * How a canvas that zooms and pans shows what it draws: the zoom, and where the content's top left corner is on the
 * canvas (canvas pixels). A canvas point is the content point times the zoom, plus that offset; fitted, the content
 * fills the canvas.
 */
export interface View {
  scale: number;
  x: number;
  y: number;
}

/** The whole content, fitted to the canvas. */
export const FITTED: View = { scale: 1, x: 0, y: 0 };

/** How far a view zooms in, and how far past the content's edges it moves, as a share of the content as zoomed. */
export interface ViewLimits {
  maxZoom: number;
  margin: number;
}

/** As the building designer's plan: up to six times, and three of its sixteen squares past the edges. */
export const DEFAULT_LIMITS: ViewLimits = { maxZoom: 6, margin: 3 / 16 };

/** A canvas's size in its pixels: a square's side, or a width and a height. Fitted, the content fills it. */
export type CanvasSize = number | { width: number; height: number };

/** The width and height of a canvas size. */
export function sidesOf(size: CanvasSize): { width: number; height: number } {
  return typeof size === 'number' ? { width: size, height: size } : size;
}

/** One coordinate of the view's offset kept within its limits along a side {@code side} pixels long. */
function clampedOffset(offset: number, side: number, scale: number, margin: number): number {
  const reach = margin * side * scale;
  return Math.max(side - side * scale - reach, Math.min(reach, offset));
}

/**
 * The view kept within its limits on a canvas of {@code size}: zoomed between fitted and the most it may, and moved
 * no further than its margin past the content's edges (along each side, a share of that side), so the content never
 * leaves the canvas.
 */
export function clampedView(view: View, size: CanvasSize, limits = DEFAULT_LIMITS): View {
  const { width, height } = sidesOf(size);
  const scale = Math.max(1, Math.min(limits.maxZoom, view.scale));
  return {
    scale,
    x: clampedOffset(view.x, width, scale, limits.margin),
    y: clampedOffset(view.y, height, scale, limits.margin),
  };
}

/** The view zoomed to {@code scale} round the canvas point {@code (px, py)}, which stays where it is if it can. */
export function zoomedView(
  view: View,
  px: number,
  py: number,
  scale: number,
  size: CanvasSize,
  limits = DEFAULT_LIMITS,
): View {
  const next = Math.max(1, Math.min(limits.maxZoom, scale));
  const ratio = next / view.scale;
  return clampedView(
    { scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio },
    size,
    limits,
  );
}

/** The view after the mouse wheel turned by {@code deltaY} over the canvas point: zoomed round it, as the board. */
export function wheeledView(
  view: View,
  px: number,
  py: number,
  deltaY: number,
  size: CanvasSize,
  limits = DEFAULT_LIMITS,
): View {
  return clampedView(wheelView(view, px, py, deltaY, 1, limits.maxZoom), size, limits);
}

/** The view moved by {@code (dx, dy)} canvas pixels, as far as it goes. */
export function pannedView(
  view: View,
  dx: number,
  dy: number,
  size: CanvasSize,
  limits = DEFAULT_LIMITS,
): View {
  return clampedView({ ...view, x: view.x + dx, y: view.y + dy }, size, limits);
}

/** The view while two fingers pinch, as on the board (see {@link pinchView}), within its limits. */
export function pinchedView(
  start: PinchStart,
  distance: number,
  middle: Point2,
  size: CanvasSize,
  limits = DEFAULT_LIMITS,
): View {
  return clampedView(pinchView(start, distance, middle, 1, limits.maxZoom), size, limits);
}

/** The content point (canvas pixels of the fitted content) shown at the canvas point. */
export function contentPoint(view: View, px: number, py: number): Point2 {
  return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
}

/**
 * The view on a canvas {@code factor} times as many pixels across, showing the same: a plan's view on a larger picture
 * of it.
 */
export function resizedView(view: View, factor: number): View {
  return { scale: view.scale, x: view.x * factor, y: view.y * factor };
}

/** Whether two views are the same. */
export function sameView(a: View, b: View): boolean {
  return a.scale === b.scale && a.x === b.x && a.y === b.y;
}

/**
 * Zooming and panning a canvas as the board does, for the generators' boards (the building designer's plan, the object
 * generator's picture): the mouse wheel and a pinch zoom round the pointer; a drag with the right or middle button,
 * with the left one while Space is held over the canvas, or with two fingers moves it round; {@link fit} shows it all.
 * The canvas's owner hands it its events first, in canvas pixels; what it does not take ({@link down} and {@link move}
 * answer whether it did) are the owner's: a tool, a drag.
 */
export class PanZoom {
  /** Whether Space is held while the pointer is over the canvas: the left button then moves the view. */
  readonly spaceHeld = signal(false);
  /** Whether a pan is under way. */
  readonly panning = signal(false);
  /** Whether the whole content is in view, as it starts. */
  readonly fitted = computed(() => sameView(this.view(), FITTED));
  /** The cursor the canvas shows: a hand while it can be moved, a closed one while it is; null for the owner's. */
  readonly cursor = computed(() =>
    this.panning() ? 'grabbing' : this.spaceHeld() ? 'grab' : null,
  );

  /** A pan under way: where the pointer was (canvas pixels). */
  private pan: Point2 | null = null;
  /** The fingers on the canvas, by pointer id, where they are (canvas pixels): two of them pinch. */
  private readonly touches = new Map<number, Point2>();
  /** How the pinch under way began; null while fewer than two fingers are on the canvas. */
  private pinch: PinchStart | null = null;
  /** Whether the pointer is over the canvas, so Space means moving it rather than scrolling the page. */
  private over = false;

  /**
   * @param view the view it changes
   * @param size the canvas's size, in its pixels
   * @param limits how far it zooms and moves; a function when they change, as with the size of what is shown
   */
  constructor(
    readonly view: WritableSignal<View>,
    private readonly size: () => CanvasSize,
    private readonly limits: ViewLimits | (() => ViewLimits) = DEFAULT_LIMITS,
  ) {}

  /** The limits as they are now. */
  private get currentLimits(): ViewLimits {
    return typeof this.limits === 'function' ? this.limits() : this.limits;
  }

  /**
   * The mouse wheel zooms in or out round the pointer; where it is zoomed as far as it goes, the page scrolls on
   * instead (but a pinch on a trackpad, which comes with Ctrl, never zooms the page).
   */
  wheel(event: WheelEvent, at: Point2): void {
    const next = wheeledView(
      this.view(),
      at.x,
      at.y,
      event.deltaY,
      this.size(),
      this.currentLimits,
    );
    if (event.ctrlKey || !sameView(next, this.view())) {
      event.preventDefault();
    }
    this.view.set(next);
  }

  /**
   * A press: taken (true) when it moves the view: a second finger (the two then pinch), the right or middle button,
   * or the left one while Space is held. Any other is the owner's.
   */
  down(event: PointerEvent, at: Point2): boolean {
    if (event.pointerType === 'touch') {
      this.touches.set(event.pointerId, at);
      if (this.touches.size >= 2) {
        this.startPinch();
        return true;
      }
    }
    if (event.button === 1 || event.button === 2 || (event.button === 0 && this.spaceHeld())) {
      this.grab(at);
      return true;
    }
    return false;
  }

  /** Begins a pan from the canvas point, whatever the button: on a canvas without tools of its own, any drag. */
  grab(at: Point2): void {
    this.pan = at;
    this.panning.set(true);
  }

  /** A move: taken (true) while it pinches or pans. */
  move(event: PointerEvent, at: Point2): boolean {
    if (this.touches.has(event.pointerId)) {
      this.touches.set(event.pointerId, at);
      if (this.pinch) {
        this.followPinch();
        return true;
      }
    }
    if (this.pan) {
      const dx = at.x - this.pan.x;
      const dy = at.y - this.pan.y;
      this.view.set(pannedView(this.view(), dx, dy, this.size(), this.currentLimits));
      this.pan = at;
      return true;
    }
    return false;
  }

  /** A pointer let go of (or lost): its pan or pinch ends. */
  up(event: PointerEvent): void {
    this.touches.delete(event.pointerId);
    if (this.touches.size < 2) {
      this.pinch = null;
    }
    this.pan = null;
    this.panning.set(false);
  }

  /** The pointer came over the canvas, or left it. */
  hover(over: boolean): void {
    this.over = over;
  }

  /**
   * A key pressed or let go of anywhere: Space held over the canvas lets the left button move the view, as in most
   * drawing programs, and does not scroll the page then; typed into a field, it is a space.
   */
  key(event: KeyboardEvent, down: boolean): void {
    if (event.key !== ' ') {
      return;
    }
    if (!down) {
      this.spaceHeld.set(false);
      return;
    }
    if (this.over && !isTyping(event.target)) {
      event.preventDefault();
      this.spaceHeld.set(true);
    }
  }

  /** The window lost the keyboard: Space is no longer held. */
  blur(): void {
    this.spaceHeld.set(false);
  }

  /** Shows the whole content again. */
  fit(): void {
    this.view.set(FITTED);
  }

  private startPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    const view = this.view();
    this.pinch = {
      distance,
      boardPoint: contentPoint(view, middle.x, middle.y),
      scale: view.scale,
    };
  }

  private followPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    this.view.set(pinchedView(this.pinch!, distance, middle, this.size(), this.currentLimits));
  }
}
