import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import type { Point } from '../core/point';
import { isTyping } from '../board/typing';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { FITTED, PanZoom, View, ViewLimits, zoomedView } from '../ui/pan-zoom';
import { valueOf } from '../ui/dom-events';
import { newSeed } from '../objects/noise';
import { BackgroundRendering, Region } from './background-rendering';
import { Flat, flatten, nearestOnFlat } from './curves';
import {
  alwaysClosed,
  BackgroundDesign,
  BOUNDARY_DEFAULTS,
  BoundaryStyle,
  CurvePoint,
  Feature,
  FeatureKind,
  fewestPoints,
  newFeature,
} from './design';
import {
  addFeature,
  changeFeature,
  deletePoint,
  insertPoint,
  moveFeature,
  moveHandle,
  movePoint,
  removeFeature,
  widthOf,
} from './design-edits';
import { DesignHistory } from './design-history';
import { boardPoint, canvasPointOf, editorFrame, regionOnCanvas, viewRegion } from './editor-view';
import { SQUARE } from './materials';
import { backgroundSize } from './settings';

/** The canvas's size on the page before it is measured (and in tests, where nothing is laid out). */
const FIRST_SIZE = { width: 960, height: 600 };
/** How long the view, or a drag, must rest before what it shows is rendered again, in milliseconds. */
const SETTLE_MS = 150;
/** How many times fewer pixels each way the quick first look has. */
const QUICK = 4;
/** The darkness over the margin round the map. */
const VEIL = 'rgba(0, 0, 0, 0.45)';
/** The ground behind everything, where nothing is rendered yet. */
const EMPTY = '#1b1c20';
/** The color of the chosen feature and its handles. */
const CHOSEN = '#ffcc33';
/** How far a point or handle can be taken from, and how big it is drawn, in CSS pixels. */
const HANDLE = 7;
/** How far the pointer moves before a press becomes a drag, in CSS pixels. */
const SLOP = 3;

/** A tool of the editor: choosing and changing features, or drawing one of a kind. */
export type Tool = 'select' | FeatureKind;

/** The tools, in the order of the toolbar. */
const TOOLS: readonly { id: Tool; icon: IconName; label: string; hint: string }[] = [
  {
    id: 'select',
    icon: 'pointer',
    label: 'Select',
    hint: 'Click a feature to choose it; drag its points, handles, or itself; double-click its line to add a point; Delete takes the marked point (or the feature) away',
  },
  {
    id: 'road',
    icon: 'road',
    label: 'Road',
    hint: 'Click along the road; double-click, Enter or a right click ends it',
  },
  {
    id: 'river',
    icon: 'river',
    label: 'River',
    hint: 'Click along the river; double-click, Enter or a right click ends it',
  },
  {
    id: 'lake',
    icon: 'lake',
    label: 'Lake',
    hint: 'Click round the lake, or drag an oval; click the first point, Enter or double-click closes it',
  },
  {
    id: 'area',
    icon: 'area',
    label: 'Area',
    hint: 'Click round the area of another ground, or drag an oval; click the first point, Enter or double-click closes it',
  },
  {
    id: 'boundary',
    icon: 'boundary',
    label: 'Fence or wall',
    hint: 'Click along the fence, wall or hedge; double-click, Enter or a right click ends it',
  },
];

/** The boundaries a new one can be. */
export const BOUNDARY_STYLES: readonly { id: BoundaryStyle; label: string }[] = [
  { id: 'stone-wall', label: 'Dry stone wall' },
  { id: 'fence', label: 'Wooden fence' },
  { id: 'palisade', label: 'Palisade' },
  { id: 'hedge', label: 'Hedge' },
];

/** A region rendered (or being rendered): its pixels on a canvas of their own, and how many of its rows are done. */
interface Layer {
  region: Region;
  canvas: HTMLCanvasElement;
  image: ImageData;
  rows: number;
}

/** A press being dragged: what it takes hold of, where it began, and whether it has moved yet. */
type Drag = (
  | { kind: 'point'; id: string; index: number }
  | { kind: 'handle'; id: string; index: number; which: 'in' | 'out' }
  | { kind: 'feature'; id: string; from: Point }
  | { kind: 'oval'; from: Point; to: Point }
) & { start: Point; moved: boolean };

/** A new feature's id: random, and not one the design has. */
function newId(kind: FeatureKind, design: BackgroundDesign): string {
  let id: string;
  do {
    id = `${kind}-${Math.random().toString(36).slice(2, 8)}`;
  } while (design.features.some((f) => f.id === id));
  return id;
}

/** Eight points round an oval between two corners, a little uneven, as a lake or area to start from. */
export function ovalPoints(from: Point, to: Point, seed: number): CurvePoint[] {
  const cx = (from.x + to.x) / 2;
  const cy = (from.y + to.y) / 2;
  const rx = Math.abs(to.x - from.x) / 2;
  const ry = Math.abs(to.y - from.y) / 2;
  return Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2;
    // A steady unevenness from the seed: the same drag and seed always give the same oval.
    const jitter = 1 + 0.12 * Math.sin(seed * 0.001 + i * 2.7);
    return { x: cx + Math.cos(angle) * rx * jitter, y: cy + Math.sin(angle) * ry * jitter };
  });
}

/**
 * The background generator's editor: the design rendered as the view shows it, the map's edge marked and the margin
 * round it darkened, its features' lines drawn over it. Features are drawn with their tools, chosen and changed with
 * Select; every change goes to the shared {@link DesignHistory}. It zooms and moves as the generators' boards do
 * ({@link PanZoom}); with Select, a left drag where there is no feature moves it round too. What it shows is rendered in
 * two passes, a quick coarse look and then every pixel, a band at a time; while the view moves or a feature is dragged,
 * the last picture is shown until the new one is ready.
 */
@Component({
  selector: 'app-background-designer',
  imports: [Icon],
  host: {
    '(keydown)': 'onKey($event)',
    '(window:keydown)': 'panZoom.key($event, true)',
    '(window:keyup)': 'panZoom.key($event, false)',
    '(window:blur)': 'panZoom.blur()',
  },
  template: `
    <div class="toolbar" role="toolbar" aria-label="Tools">
      @for (t of tools; track t.id) {
        <button
          type="button"
          class="tool"
          [attr.aria-label]="t.label"
          [class.active]="tool() === t.id"
          [attr.aria-pressed]="tool() === t.id"
          [title]="t.label + ': ' + t.hint"
          (click)="choose(t.id)"
        >
          <app-icon [name]="t.icon" [size]="18" />
        </button>
      }
      @if (tool() === 'boundary') {
        <select aria-label="New boundary" (change)="boundaryStyle.set($any(valueOf($event)))">
          @for (b of boundaryStyles; track b.id) {
            <option [value]="b.id" [selected]="b.id === boundaryStyle()">{{ b.label }}</option>
          }
        </select>
      }
      <span class="spacer"></span>
      <button
        type="button"
        class="tool"
        aria-label="Undo"
        title="Undo (Ctrl+Z)"
        [disabled]="!history().canUndo()"
        (click)="history().undo()"
      >
        <app-icon name="revert" [size]="18" />
      </button>
      <button
        type="button"
        class="tool"
        aria-label="Redo"
        title="Redo (Ctrl+Shift+Z)"
        [disabled]="!history().canRedo()"
        (click)="history().redo()"
      >
        <app-icon name="redo" [size]="18" />
      </button>
      <button
        type="button"
        class="tool"
        aria-label="Full size"
        title="Show the picture at full size: as large as on the board at 100%"
        (click)="fullSize()"
      >
        1:1
      </button>
      <button
        type="button"
        class="tool"
        aria-label="Fit the map"
        title="Show the whole map again"
        [disabled]="panZoom.fitted()"
        (click)="panZoom.fit()"
      >
        <app-icon name="fit-view" [size]="18" />
      </button>
    </div>
    <div class="stage" #stage>
      <canvas
        #canvas
        tabindex="0"
        role="application"
        [attr.aria-label]="label()"
        title="Scroll or pinch to zoom; drag with the right or middle button, or hold Space, to move round"
        [width]="pixels().width"
        [height]="pixels().height"
        [style.cursor]="cursor()"
        (pointerdown)="onDown($event)"
        (pointermove)="onMove($event)"
        (pointerup)="onUp($event)"
        (pointercancel)="onUp($event)"
        (pointerenter)="panZoom.hover(true)"
        (pointerleave)="hover.set(null); panZoom.hover(false)"
        (dblclick)="onDoubleClick($event)"
        (wheel)="panZoom.wheel($event, canvasPoint($event))"
        (contextmenu)="onContextMenu($event)"
      ></canvas>
    </div>
    <p class="hint" aria-live="polite">{{ hint() }}</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    .spacer {
      flex: 1;
    }
    .tool {
      min-width: 2.25rem;
      height: 2.25rem;
      padding: 0 var(--space-xs);
    }
    /* As high as the buttons beside it, so that the picture stays where it is when the list comes. */
    .toolbar select {
      height: 2.25rem;
      padding-block: 0;
    }
    .stage {
      position: relative;
      height: max(360px, min(74dvh, 1000px));
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: ${EMPTY};
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
      /* Fingers zoom and move the picture rather than the page. */
      touch-action: none;
    }
    /* Room for two lines, which some tools' hints take: a page that got shorter would move the picture under the
       pointer when a tool is chosen, in a window scrolled to the bottom. */
    .hint {
      min-height: 2lh;
      margin: 0;
      color: var(--muted);
    }
  `,
})
export class BackgroundDesigner {
  /** The design and its steps, shared with the page's settings and list of features. */
  readonly history = input.required<DesignHistory>();
  /** The chosen feature's id; null for none. */
  readonly selected = model<string | null>(null);
  /** How the editor is zoomed and moved. */
  readonly view = model<View>(FITTED);

  protected readonly tools = TOOLS;
  protected readonly boundaryStyles = BOUNDARY_STYLES;
  protected readonly valueOf = valueOf;
  protected readonly tool = signal<Tool>('select');
  /** What a new boundary is. */
  protected readonly boundaryStyle = signal<BoundaryStyle>('stone-wall');
  /** The points of a feature being drawn, in squares; null while none is. */
  protected readonly drawing = signal<{ kind: FeatureKind; points: CurvePoint[] } | null>(null);
  /** Where the pointer is on the board, in board pixels; null while it is not over the canvas. */
  protected readonly hover = signal<Point | null>(null);
  /** The chosen feature's marked point, which Delete, the arrow keys and the width field act on; null for none. */
  readonly marked = model<number | null>(null);
  /** The oval being dragged with the Lake or Area tool, in squares; null while none is. */
  private readonly oval = signal<{ from: Point; to: Point } | null>(null);
  private drag: Drag | null = null;

  private readonly rendering = inject(BackgroundRendering);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  /** The design as it is now. */
  readonly design = computed(() => this.history().design());
  /** The canvas's size on the page, in CSS pixels. */
  protected readonly cssSize = signal(FIRST_SIZE);
  /** Canvas pixels per CSS pixel: sharp on a fine screen, at most twice as many. */
  private readonly ratio = Math.min(2, globalThis.devicePixelRatio || 1);
  /** The canvas's own pixels. */
  protected readonly pixels = computed(() => ({
    width: Math.max(1, Math.round(this.cssSize().width * this.ratio)),
    height: Math.max(1, Math.round(this.cssSize().height * this.ratio)),
  }));
  /** The map's size, in board pixels. */
  private readonly mapSize = computed(() => backgroundSize(this.design().base));
  /** What the editor shows fitted. */
  readonly frame = computed(() => {
    const map = this.mapSize();
    const canvas = this.pixels();
    return editorFrame(map.width, map.height, canvas.width, canvas.height);
  });
  /** The zoom at which a board pixel takes a CSS pixel, as on the board at 100%. */
  private readonly fullScale = computed(() => this.frame().perPixel * this.ratio);
  /** As far in as twice the full size, at least six times the fitted view. */
  private readonly limits = computed<ViewLimits>(() => ({
    maxZoom: Math.max(6, 2 * this.fullScale()),
    margin: 0.1,
  }));
  protected readonly panZoom = new PanZoom(
    this.view,
    () => this.pixels(),
    () => this.limits(),
  );
  protected readonly label = computed(() => {
    const { base, features } = this.design();
    const count = features.length;
    return `The background, ${base.widthSquares} by ${base.heightSquares} squares, with ${count} ${count === 1 ? 'feature' : 'features'}`;
  });
  /** What the tool in hand does, or what is being drawn. */
  protected readonly hint = computed(() => {
    const drawing = this.drawing();
    if (drawing) {
      const closed = alwaysClosed(drawing.kind);
      const needed = fewestPoints(closed) - drawing.points.length;
      return needed > 0
        ? `${needed} more ${needed === 1 ? 'point' : 'points'} at least; Escape stops.`
        : closed
          ? 'Click the first point, double-click or press Enter to close it; Escape stops.'
          : 'Double-click, press Enter or right-click to end it; Escape stops.';
    }
    return TOOLS.find((t) => t.id === this.tool())!.hint;
  });
  protected readonly cursor = computed(
    () => this.panZoom.cursor() ?? (this.tool() === 'select' ? 'default' : 'crosshair'),
  );

  /** The features' lines in board pixels, flattened once for each version of a feature. */
  private readonly flats = new WeakMap<Feature, Flat>();
  /** The last region rendered whole, shown until a newer one is. */
  private base: Layer | null = null;
  /** The region being rendered, its rows shown as they come. */
  private partial: Layer | null = null;
  /** Counts the renders begun: a render whose number is no longer the last stops. */
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The design rendered last, to tell a change of it (rendered at once) from a move of the view. */
  private renderedDesign: BackgroundDesign | null = null;

  constructor() {
    const destroyed = inject(DestroyRef);
    // Drawn again whenever anything shown changes, the pointer and what is chosen too.
    afterRenderEffect(() => {
      this.design();
      this.view();
      this.pixels();
      this.selected();
      this.marked();
      this.drawing();
      this.hover();
      this.oval();
      this.draw();
    });
    // Rendered again only when the picture changes: the design, the view, the canvas's size.
    afterRenderEffect(() => this.schedule(this.design(), this.view(), this.pixels()));
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          this.cssSize.set({ width: Math.round(width), height: Math.round(height) });
        }
      });
      observer.observe(this.stage().nativeElement);
      destroyed.onDestroy(() => observer.disconnect());
    });
    destroyed.onDestroy(() => {
      clearTimeout(this.timer);
      this.run++;
    });
  }

  /** Takes a tool in hand; what was being drawn is ended. */
  protected choose(tool: Tool): void {
    this.finish();
    this.tool.set(tool);
  }

  /** Zooms to full size round the middle of what is shown. */
  protected fullSize(): void {
    const { width, height } = this.pixels();
    this.view.set(
      zoomedView(
        this.view(),
        width / 2,
        height / 2,
        this.fullScale(),
        this.pixels(),
        this.limits(),
      ),
    );
  }

  /** The chosen feature, if there is one in the design. */
  private chosen(): Feature | null {
    const id = this.selected();
    return this.design().features.find((f) => f.id === id) ?? null;
  }

  /** A feature's line in board pixels. */
  private flatOf(feature: Feature): Flat {
    let flat = this.flats.get(feature);
    if (!flat) {
      flat = flatten(feature.curve, widthOf(feature), SQUARE);
      this.flats.set(feature, flat);
    }
    return flat;
  }

  /** The board point under a canvas point, in squares. */
  private squaresAt(at: Point): Point {
    const b = boardPoint(this.frame(), this.view(), at.x, at.y);
    return { x: b.x / SQUARE, y: b.y / SQUARE };
  }

  /** Where a point in squares shows on the canvas. */
  private onCanvas(p: Point): Point {
    return canvasPointOf(this.frame(), this.view(), p.x * SQUARE, p.y * SQUARE);
  }

  /** How many board pixels a CSS pixel stands for, as the view is zoomed. */
  private boardPerCss(): number {
    return (this.frame().perPixel / this.view().scale) * this.ratio;
  }

  /** The chosen feature's point or handle under a canvas point, if any: handles before points, as drawn over them. */
  private gripAt(at: Point): Drag | null {
    const feature = this.chosen();
    if (!feature) {
      return null;
    }
    const reach = HANDLE * this.ratio;
    const near = (p: Point) => {
      const c = this.onCanvas(p);
      return Math.abs(c.x - at.x) <= reach && Math.abs(c.y - at.y) <= reach;
    };
    const points = feature.curve.points;
    if (feature.curve.mode === 'bezier') {
      for (let i = points.length - 1; i >= 0; i--) {
        for (const which of ['in', 'out'] as const) {
          const h = points[i][which];
          if (h && near({ x: points[i].x + h.x, y: points[i].y + h.y })) {
            return { kind: 'handle', id: feature.id, index: i, which, start: at, moved: false };
          }
        }
      }
    }
    for (let i = points.length - 1; i >= 0; i--) {
      if (near(points[i])) {
        return { kind: 'point', id: feature.id, index: i, start: at, moved: false };
      }
    }
    return null;
  }

  /** The topmost feature under a board point (board pixels): inside its outline, or on its line within its width. */
  featureAt(b: Point): Feature | null {
    const slack = HANDLE * this.boardPerCss();
    const features = this.design().features;
    for (let f = features.length - 1; f >= 0; f--) {
      const feature = features[f];
      const flat = this.flatOf(feature);
      const nearest = nearestOnFlat(flat, b.x, b.y);
      if (!nearest) {
        continue;
      }
      const hw = flat.hws[nearest.segment] ?? 0;
      if (nearest.distance <= hw + slack || (flat.closed && insideFlat(flat, b.x, b.y))) {
        return feature;
      }
    }
    return null;
  }

  protected onDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    const at = this.canvasPoint(event);
    if (this.panZoom.down(event, at)) {
      this.drag = null;
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const sq = this.squaresAt(at);
    const tool = this.tool();
    if (tool === 'select') {
      this.pressWithSelect(at, sq);
      return;
    }
    const drawing = this.drawing();
    if (!drawing) {
      this.drawing.set({ kind: tool, points: [sq] });
      if (alwaysClosed(tool)) {
        this.drag = { kind: 'oval', from: sq, to: sq, start: at, moved: false };
      }
      return;
    }
    const closes =
      alwaysClosed(drawing.kind) &&
      drawing.points.length >= fewestPoints(true) &&
      distanceOnCanvas(this.onCanvas(drawing.points[0]), at) <= HANDLE * this.ratio;
    if (closes) {
      this.finish();
    } else {
      this.drawing.set({ ...drawing, points: [...drawing.points, sq] });
    }
  }

  /** A press with Select: a handle or point of the chosen feature, another feature, or nothing (the view moves). */
  private pressWithSelect(at: Point, sq: Point): void {
    const grip = this.gripAt(at);
    if (grip) {
      this.drag = grip;
      if (grip.kind === 'point') {
        this.marked.set(grip.index);
      }
      return;
    }
    const feature = this.featureAt({ x: sq.x * SQUARE, y: sq.y * SQUARE });
    if (feature) {
      if (feature.id !== this.selected()) {
        this.marked.set(null);
      }
      this.selected.set(feature.id);
      this.drag = { kind: 'feature', id: feature.id, from: sq, start: at, moved: false };
    } else {
      this.selected.set(null);
      this.marked.set(null);
      this.panZoom.grab(at);
    }
  }

  protected onMove(event: PointerEvent): void {
    const at = this.canvasPoint(event);
    if (this.panZoom.move(event, at)) {
      return;
    }
    const sq = this.squaresAt(at);
    this.hover.set({ x: sq.x * SQUARE, y: sq.y * SQUARE });
    const drag = this.drag;
    if (!drag || (!drag.moved && distanceOnCanvas(drag.start, at) < SLOP * this.ratio)) {
      return;
    }
    // The first move of a drag is a step of its own; the rest only follow it.
    const record = !drag.moved;
    drag.moved = true;
    const design = this.design();
    switch (drag.kind) {
      case 'point':
        this.change(
          changeFeature(design, drag.id, (f) => movePoint(f, drag.index, sq.x, sq.y)),
          record,
        );
        break;
      case 'handle':
        this.change(
          changeFeature(design, drag.id, (f) => {
            const p = f.curve.points[drag.index];
            return moveHandle(
              f,
              drag.index,
              drag.which,
              { x: sq.x - p.x, y: sq.y - p.y },
              !event.altKey,
            );
          }),
          record,
        );
        break;
      case 'feature':
        this.change(
          changeFeature(design, drag.id, (f) =>
            moveFeature(f, sq.x - drag.from.x, sq.y - drag.from.y),
          ),
          record,
        );
        drag.from = sq;
        break;
      case 'oval':
        drag.to = sq;
        this.oval.set({ from: drag.from, to: sq });
        break;
    }
  }

  protected onUp(event: PointerEvent): void {
    this.panZoom.up(event);
    const drag = this.drag;
    this.drag = null;
    if (drag?.kind === 'oval' && drag.moved) {
      this.oval.set(null);
      const drawing = this.drawing();
      if (drawing) {
        this.drawing.set({ kind: drawing.kind, points: ovalPoints(drag.from, drag.to, newSeed()) });
        this.finish();
      }
    } else if (drag?.moved) {
      // The drag is over: what it changed is rendered now, without waiting.
      this.schedule(this.design(), this.view(), this.pixels(), 0);
    }
  }

  /** A double-click ends the feature being drawn; with Select, on the chosen feature's line it adds a point there. */
  protected onDoubleClick(event: MouseEvent): void {
    const drawing = this.drawing();
    if (drawing) {
      // The double-click's second press added a point on top of the first one's.
      const points = drawing.points;
      const [a, b] = points.slice(-2);
      if (points.length >= 2 && a.x === b.x && a.y === b.y) {
        this.drawing.set({ ...drawing, points: points.slice(0, -1) });
      }
      this.finish();
      return;
    }
    const feature = this.chosen();
    if (this.tool() !== 'select' || !feature) {
      return;
    }
    const sq = this.squaresAt(this.canvasPoint(event));
    const flat = this.flatOf(feature);
    const nearest = nearestOnFlat(flat, sq.x * SQUARE, sq.y * SQUARE);
    const reach = HANDLE * this.boardPerCss() + (nearest ? (flat.hws[nearest.segment] ?? 0) : 0);
    if (nearest && nearest.distance <= reach) {
      this.change(
        changeFeature(this.design(), feature.id, (f) =>
          insertPoint(f, nearest.span, nearest.spanT),
        ),
      );
      this.marked.set(nearest.span + 1);
    }
  }

  /** A right click ends the feature being drawn; the canvas has no menu of its own (the right button moves it). */
  protected onContextMenu(event: Event): void {
    event.preventDefault();
    this.finish();
  }

  protected onKey(event: KeyboardEvent): void {
    if (isTyping(event.target)) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.history().redo();
      } else {
        this.history().undo();
      }
    } else if (event.key === 'Enter' && this.drawing()) {
      event.preventDefault();
      this.finish();
    } else if (event.key === 'Escape') {
      this.finish();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.deleteMarked();
    } else if (event.key.startsWith('Arrow')) {
      this.nudge(event);
    }
  }

  /** Takes the marked point away, or the chosen feature where no point is marked. */
  private deleteMarked(): void {
    const feature = this.chosen();
    if (!feature) {
      return;
    }
    const index = this.marked();
    if (index === null) {
      this.change(removeFeature(this.design(), feature.id));
      this.selected.set(null);
      return;
    }
    const fewer = deletePoint(feature, index);
    if (fewer) {
      this.change(changeFeature(this.design(), feature.id, () => fewer));
      this.marked.set(null);
    }
  }

  /** Moves the marked point a tenth of a square with an arrow key (a whole square with Shift). */
  private nudge(event: KeyboardEvent): void {
    const feature = this.chosen();
    const index = this.marked();
    const ways: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const way = ways[event.key];
    if (!feature || index === null || !way) {
      return;
    }
    event.preventDefault();
    const by = event.shiftKey ? 1 : 0.1;
    const p = feature.curve.points[index];
    this.change(
      changeFeature(this.design(), feature.id, (f) =>
        movePoint(f, index, p.x + way.x * by, p.y + way.y * by),
      ),
    );
  }

  /** Ends the feature being drawn: added to the design and chosen when it has points enough, dropped otherwise. */
  private finish(): void {
    const drawing = this.drawing();
    if (!drawing) {
      return;
    }
    this.drawing.set(null);
    this.oval.set(null);
    const design = this.design();
    const id = newId(drawing.kind, design);
    let feature = newFeature(drawing.kind, drawing.points, id, newSeed());
    if (!feature) {
      return;
    }
    if (feature.kind === 'boundary') {
      const style = this.boundaryStyle();
      feature = { ...feature, style, ...BOUNDARY_DEFAULTS[style] };
    }
    this.change(addFeature(design, feature));
    this.selected.set(id);
    this.marked.set(null);
  }

  /** A change of the design, a step of its own unless a drag goes on. */
  private change(next: BackgroundDesign, record = true): void {
    this.history().change(next, record);
  }

  /** The pointer's place on the canvas, in its own pixels. */
  protected canvasPoint(event: MouseEvent): Point {
    const box = this.canvas().nativeElement.getBoundingClientRect();
    const { width, height } = this.pixels();
    return {
      x: (event.clientX - box.left) * (box.width > 0 ? width / box.width : 1),
      y: (event.clientY - box.top) * (box.height > 0 ? height / box.height : 1),
    };
  }

  /**
   * Renders what is shown again: at once after the design changed, once it rests after the view moved or while a
   * feature is dragged ({@code delay} when given).
   */
  private schedule(
    design: BackgroundDesign,
    view: View,
    pixels: { width: number; height: number },
    delay?: number,
  ): void {
    clearTimeout(this.timer);
    this.run++;
    const changed = this.renderedDesign !== design;
    const wait = delay ?? (changed && !this.drag?.moved ? 0 : SETTLE_MS);
    this.timer = setTimeout(() => void this.render(design, view, pixels), wait);
  }

  /** Renders the view: a quick coarse look, then every pixel, a band at a time; stops when another render begins. */
  private async render(
    design: BackgroundDesign,
    view: View,
    pixels: { width: number; height: number },
  ): Promise<void> {
    const run = ++this.run;
    const canceled = () => run !== this.run;
    const frame = this.frame();
    this.renderedDesign = design;
    const quick = viewRegion(frame, view, pixels.width, pixels.height, QUICK);
    let coarse: Layer | null = null;
    const quickDone = await this.rendering.region(
      design,
      quick,
      (data, first, end) => (coarse = this.layerOf(quick, data, first, end, coarse)),
      canceled,
    );
    if (!quickDone) {
      return;
    }
    this.base = coarse;
    this.draw();
    const full = viewRegion(frame, view, pixels.width, pixels.height);
    const fullDone = await this.rendering.region(
      design,
      full,
      (data, first, end) => {
        this.partial = this.layerOf(
          full,
          data,
          first,
          end,
          this.partial?.region === full ? this.partial : null,
        );
        this.draw();
      },
      canceled,
    );
    if (fullDone) {
      this.base = this.partial;
      this.partial = null;
      this.draw();
    } else if (this.partial?.region === full) {
      this.partial = null;
    }
  }

  /**
   * A region's layer with a band of rows put on its canvas (bands come in any order; the rows not rendered yet are
   * see-through); null where there is no canvas.
   */
  private layerOf(
    region: Region,
    data: Uint8ClampedArray<ArrayBuffer>,
    firstRow: number,
    endRow: number,
    layer: Layer | null,
  ): Layer | null {
    if (!layer) {
      const canvas = document.createElement('canvas');
      canvas.width = region.columns;
      canvas.height = region.rows;
      if (!canvas.getContext('2d')) {
        return null;
      }
      layer = { region, canvas, image: new ImageData(data, region.columns, region.rows), rows: 0 };
    }
    if (endRow > firstRow) {
      layer.canvas
        .getContext('2d')!
        .putImageData(layer.image, 0, 0, 0, firstRow, region.columns, endRow - firstRow);
      layer.rows += endRow - firstRow;
    }
    return layer;
  }

  /**
   * Draws the layers as the view shows them, the margin round the map darkened and its edge marked, and over them the
   * features' lines: the chosen one with its points (and handles), and the one being drawn.
   */
  private draw(): void {
    const canvas = this.canvas().nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    const frame = this.frame();
    const view = this.view();
    const { width, height } = this.pixels();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = EMPTY;
    ctx.fillRect(0, 0, width, height);
    // Smoothed, zoomed in past full size too, as the board shows a background.
    ctx.imageSmoothingEnabled = true;
    for (const layer of [this.base, this.partial]) {
      if (layer && layer.rows > 0) {
        const at = regionOnCanvas(frame, view, layer.region);
        ctx.drawImage(layer.canvas, at.x, at.y, at.width, at.height);
      }
    }
    const map = this.mapSize();
    const corner = canvasPointOf(frame, view, 0, 0);
    const end = canvasPointOf(frame, view, map.width, map.height);
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.rect(corner.x, corner.y, end.x - corner.x, end.y - corner.y);
    ctx.fillStyle = VEIL;
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = this.ratio;
    ctx.strokeRect(corner.x, corner.y, end.x - corner.x, end.y - corner.y);
    this.drawFeatures(ctx);
  }

  /** Traces a line of board-pixel vertices on the canvas. */
  private trace(ctx: CanvasRenderingContext2D, xs: ArrayLike<number>, ys: ArrayLike<number>): void {
    const frame = this.frame();
    const view = this.view();
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const c = canvasPointOf(frame, view, xs[i], ys[i]);
      if (i === 0) {
        ctx.moveTo(c.x, c.y);
      } else {
        ctx.lineTo(c.x, c.y);
      }
    }
  }

  /** The features' lines over the picture, the chosen one with its points and handles, and the one being drawn. */
  private drawFeatures(ctx: CanvasRenderingContext2D): void {
    const r = this.ratio;
    const chosenId = this.selected();
    for (const feature of this.design().features) {
      const flat = this.flatOf(feature);
      const chosen = feature.id === chosenId;
      this.trace(ctx, flat.xs, flat.ys);
      ctx.setLineDash(feature.hidden ? [4 * r, 4 * r] : []);
      ctx.lineWidth = (chosen ? 3 : 2.5) * r;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.stroke();
      ctx.lineWidth = (chosen ? 1.5 : 1) * r;
      ctx.strokeStyle = chosen ? CHOSEN : 'rgba(255, 255, 255, 0.8)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const chosen = this.chosen();
    if (chosen) {
      this.drawEdges(ctx, this.flatOf(chosen));
      this.drawGrips(ctx, chosen);
    }
    this.drawDrawing(ctx);
  }

  /** The chosen road's, river's or boundary's edges, its half width either side of its line, as it is wide. */
  private drawEdges(ctx: CanvasRenderingContext2D, flat: Flat): void {
    const n = flat.xs.length;
    if (n < 2 || !flat.hws.some((hw) => hw > 0)) {
      return;
    }
    const sides: [number[], number[]][] = [
      [[], []],
      [[], []],
    ];
    for (let i = 0; i < n; i++) {
      // The vertex's normal: across the segments either side of it.
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const dx = flat.xs[b] - flat.xs[a];
      const dy = flat.ys[b] - flat.ys[a];
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      const nx = -dy / length;
      const ny = dx / length;
      for (const [side, sign] of [
        [sides[0], 1],
        [sides[1], -1],
      ] as const) {
        side[0].push(flat.xs[i] + nx * flat.hws[i] * sign);
        side[1].push(flat.ys[i] + ny * flat.hws[i] * sign);
      }
    }
    ctx.setLineDash([3 * this.ratio, 3 * this.ratio]);
    ctx.lineWidth = this.ratio;
    ctx.strokeStyle = CHOSEN;
    for (const [xs, ys] of sides) {
      this.trace(ctx, xs, ys);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** The chosen feature's points, the marked one filled, and its handles in Bézier mode. */
  private drawGrips(ctx: CanvasRenderingContext2D, feature: Feature): void {
    const r = this.ratio;
    const size = HANDLE * r;
    const marked = this.marked();
    feature.curve.points.forEach((p, i) => {
      const c = this.onCanvas(p);
      if (feature.curve.mode === 'bezier') {
        for (const h of [p.in, p.out]) {
          if (h) {
            const e = this.onCanvas({ x: p.x + h.x, y: p.y + h.y });
            ctx.beginPath();
            ctx.moveTo(c.x, c.y);
            ctx.lineTo(e.x, e.y);
            ctx.strokeStyle = CHOSEN;
            ctx.lineWidth = r;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(e.x, e.y, size * 0.6, 0, Math.PI * 2);
            ctx.fillStyle = EMPTY;
            ctx.fill();
            ctx.stroke();
          }
        }
      }
      ctx.fillStyle = i === marked ? CHOSEN : EMPTY;
      ctx.strokeStyle = CHOSEN;
      ctx.lineWidth = 1.5 * r;
      ctx.fillRect(c.x - size / 2, c.y - size / 2, size, size);
      ctx.strokeRect(c.x - size / 2, c.y - size / 2, size, size);
    });
  }

  /** The feature being drawn: its line so far to the pointer, or the oval being dragged, and its points. */
  private drawDrawing(ctx: CanvasRenderingContext2D): void {
    const drawing = this.drawing();
    if (!drawing) {
      return;
    }
    const r = this.ratio;
    const oval = this.oval();
    const hover = this.hover();
    const points = oval
      ? ovalPoints(oval.from, oval.to, 0)
      : hover
        ? [...drawing.points, { x: hover.x / SQUARE, y: hover.y / SQUARE }]
        : drawing.points;
    if (points.length >= 2) {
      const closed = alwaysClosed(drawing.kind) && points.length >= 3;
      const flat = flatten({ points, closed, mode: 'smooth' }, 0, SQUARE);
      this.trace(ctx, flat.xs, flat.ys);
      ctx.setLineDash([6 * r, 4 * r]);
      ctx.lineWidth = 1.5 * r;
      ctx.strokeStyle = CHOSEN;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const size = HANDLE * r;
    if (!oval) {
      for (const p of drawing.points) {
        const c = this.onCanvas(p);
        ctx.fillStyle = CHOSEN;
        ctx.fillRect(c.x - size / 2, c.y - size / 2, size, size);
      }
    }
  }
}

/** How far apart two canvas points are. */
function distanceOnCanvas(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/** Whether a point is inside a closed flattened line (even-odd, as the renderer has it). */
function insideFlat(flat: Flat, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0; i + 1 < flat.xs.length; i++) {
    const ya = flat.ys[i];
    const yb = flat.ys[i + 1];
    const crossing = flat.xs[i] + ((y - ya) / (yb - ya)) * (flat.xs[i + 1] - flat.xs[i]);
    if (ya > y !== yb > y && x < crossing) {
      inside = !inside;
    }
  }
  return inside;
}
