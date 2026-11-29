import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ConfirmDialog } from '../board/confirm-dialog';
import { fingers, PinchStart, Point2 } from '../board/pinch';
import { isTyping } from '../board/typing';
import { SettingsService } from '../core/settings.service';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import {
  addHearth,
  addOpening,
  addWall,
  BuildingDesign,
  designText,
  eraseAt,
  fillFloor,
  Floor,
  FLOORS,
  HALVES,
  hearthAt,
  hearthFires,
  inside,
  innerWalls,
  OpeningKind,
  outline,
  rooms,
  setSquare,
  straightLine,
  WORKSPACE,
} from './building-design';
import {
  FITTED,
  pannedView,
  pinchedView,
  planPoint,
  PlanView,
  sameView,
  wheeledView,
} from './plan-view';

type Tool =
  'squares' | 'wall' | 'door' | 'window' | 'secret' | 'opening' | 'hearth' | 'floor' | 'erase';

/** The kind of opening each opening tool places. */
const OPENING_OF: Partial<Record<Tool, OpeningKind>> = {
  door: 'DOOR',
  window: 'WINDOW',
  secret: 'SECRET_DOOR',
  opening: 'OPENING',
};

const TOOLS: readonly { id: Tool; icon: IconName; label: string; hint: string }[] = [
  {
    id: 'squares',
    icon: 'squares',
    label: 'Squares',
    hint: 'Drag over squares to add them to the building; start on one of its squares to take squares away.',
  },
  {
    id: 'wall',
    icon: 'wall',
    label: 'Inner wall',
    hint: 'Click where the wall starts and at each corner; Escape, the end-line key or a right click ends it.',
  },
  {
    id: 'door',
    icon: 'door',
    label: 'Door',
    hint: 'Click at both ends of the door, along a wall.',
  },
  {
    id: 'window',
    icon: 'window',
    label: 'Window',
    hint: 'Click at both ends of the window, along a wall.',
  },
  {
    id: 'secret',
    icon: 'secret-door',
    label: 'Secret door',
    hint: 'Click at both ends of the secret door, along a wall.',
  },
  {
    id: 'opening',
    icon: 'opening',
    label: 'Opening',
    hint: 'Click at both ends of an opening without a door, along a wall.',
  },
  {
    id: 'hearth',
    icon: 'hearth',
    label: 'Hearth',
    hint: 'Click to put a hearth a square across, with a chimney above it: in a room, against a wall, or across an inner wall for a fire on either side.',
  },
  {
    id: 'floor',
    icon: 'floor',
    label: 'Floor',
    hint: 'Pick a floor, then click a room to give it that floor.',
  },
  {
    id: 'erase',
    icon: 'eraser',
    label: 'Erase',
    hint: 'Click or drag over a wall, door, window or hearth to take it away; with Shift, only the piece of a wall between the walls crossing it.',
  },
];

/** The canvas: the whole workspace, a square of it this many pixels. */
const SQUARE_PX = 32;
const HALF_PX = SQUARE_PX / 2;
export const CANVAS_PX = WORKSPACE * SQUARE_PX;

/** How each floor is shown in the plan. */
const FLOOR_TINT: Record<Exclude<Floor, 'a'>, string> = {
  p: '#9a7048',
  f: '#b3ab9b',
  c: '#8a3440',
  d: '#6e5538',
};

/** How a hearth is shown in the plan: its masonry, and a fire in each fireplace. */
const HEARTH_COLOR = '#8a8680';
const FIRE_COLOR = '#ff8a3d';

/** How each opening is shown in the plan, as on the map. */
const OPENING_COLOR: Record<OpeningKind, string> = {
  DOOR: '#ffa500',
  WINDOW: '#9fd8ff',
  SECRET_DOOR: '#d36bff',
  OPENING: '#7ee081',
};

/**
 * The building designer: a plan of the workspace where the building's footprint is painted square by square, its
 * inner walls drawn as on the map, its doors, windows, secret doors and openings placed along walls, and each room
 * given a floor, and hearths put in. Every change goes to the parent at once ({@link changed}); Ctrl+Z and Ctrl+Shift+Z
 * (Cmd on a Mac) undo and redo them. The mouse wheel or a pinch zooms the plan in, up to twice its size, and a drag
 * with the right or middle button (or two fingers) moves it round. The generator draws the building from the design,
 * textured as its other houses.
 */
@Component({
  selector: 'app-building-designer',
  imports: [Icon, ConfirmDialog],
  host: {
    '(keydown)': 'onKey($event)',
    '(window:keydown)': 'onSpace($event, true)',
    '(window:keyup)': 'onSpace($event, false)',
    '(window:blur)': 'spaceHeld.set(false)',
  },
  template: `
    <section class="designer" aria-label="Building designer">
      <div class="toolbar" role="toolbar" aria-label="Designer tools">
        @for (t of tools; track t.id) {
          <button
            type="button"
            class="tool"
            [class.active]="tool() === t.id"
            [attr.aria-pressed]="tool() === t.id"
            [attr.aria-label]="t.label"
            [title]="t.label"
            (click)="choose(t.id)"
          >
            <app-icon [name]="t.icon" [size]="18" />
          </button>
        }
        <span class="spacer"></span>
        <button
          type="button"
          class="tool"
          aria-label="Fit the plan"
          title="Fit the whole plan in view"
          [disabled]="fitted()"
          (click)="view.set(fittedView)"
        >
          <app-icon name="fit-view" [size]="18" />
        </button>
        <button
          type="button"
          class="tool"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          [disabled]="past().length === 0"
          (click)="undo()"
        >
          <app-icon name="revert" [size]="18" />
        </button>
        <button
          type="button"
          class="tool"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          [disabled]="future().length === 0"
          (click)="redo()"
        >
          <app-icon name="redo" [size]="18" />
        </button>
      </div>
      <canvas
        #canvas
        [width]="canvasPx"
        [height]="canvasPx"
        tabindex="0"
        title="Scroll or pinch to zoom in, up to six times the size; drag with the right or middle button, or hold Space and drag, to move round"
        [style.cursor]="panning() ? 'grabbing' : spaceHeld() ? 'grab' : null"
        [attr.aria-label]="'Plan of the building: ' + summary()"
        (pointerdown)="onDown($event)"
        (pointermove)="onMove($event)"
        (pointerup)="onUp($event)"
        (pointercancel)="onUp($event)"
        (pointerenter)="overPlan = true"
        (pointerleave)="hover.set(null); overPlan = false"
        (contextmenu)="onContextMenu($event)"
        (wheel)="onWheel($event)"
      ></canvas>
      <div class="foot">
        <div class="under">
          @if (tool() === 'floor') {
            <select aria-label="Floor for rooms" name="floor" (change)="floor.set(floorOf($event))">
              @for (f of floors; track f.id) {
                <option [value]="f.id" [selected]="f.id === floor()">{{ f.label }}</option>
              }
            </select>
          }
          <p class="hint" aria-live="polite">{{ message() ?? hint() }}</p>
        </div>
        <button type="button" class="small" (click)="confirmingDrop.set(true)">
          Back to a generated house
        </button>
      </div>
      <app-confirm-dialog
        [open]="confirmingDrop()"
        heading="Back to a generated house?"
        message="The design is dropped: the house is drawn at random again, from its width and depth."
        confirmLabel="Drop the design"
        (confirmed)="drop()"
        (cancelled)="confirmingDrop.set(false)"
      />
    </section>
  `,
  styles: `
    /* The tools, the plan and what is under it, in rows of the page's grid: the plan lines up with the picture. */
    :host,
    .designer {
      display: grid;
      grid-row: span 4;
      grid-template-rows: subgrid;
      min-width: 0;
    }
    .foot {
      grid-row: span 2;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
    }
    .tool {
      display: inline-flex;
      padding: 6px;
    }
    .spacer {
      flex: 1;
    }
    canvas {
      width: 100%;
      max-width: ${CANVAS_PX}px;
      aspect-ratio: 1;
      border-radius: var(--radius-sm);
      cursor: crosshair;
      touch-action: none;
    }
    .small {
      align-self: flex-start;
    }
    .under {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    .under .hint {
      margin: 0;
      flex: 1 1 200px;
    }
  `,
})
export class BuildingDesigner {
  /** The design being changed. */
  readonly design = input.required<BuildingDesign>();
  /** The floor the walls' material gives rooms left "as the walls". */
  readonly wallFloor = input<'planks' | 'flags'>('planks');
  /** The design after each change. */
  readonly changed = output<BuildingDesign>();
  /** The design is dropped, for a generated house again. */
  readonly dropped = output<void>();

  private readonly settings = inject(SettingsService);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  protected readonly tools = TOOLS;
  protected readonly canvasPx = CANVAS_PX;
  protected readonly floors = (Object.keys(FLOORS) as Floor[]).map((id) => ({
    id,
    label: FLOORS[id],
  }));

  protected readonly tool = signal<Tool>('squares');
  protected readonly floor = signal<Floor>('c');
  /** The design as changed here, ahead of the parent passing it back. */
  private readonly local = linkedSignal(() => this.design());
  protected readonly past = signal<BuildingDesign[]>([]);
  protected readonly future = signal<BuildingDesign[]>([]);
  /** Where a wall, door or window started: the first click, in half squares. */
  protected readonly anchor = signal<{ x: number; y: number } | null>(null);
  /** Where the pointer is, in half squares. */
  protected readonly hover = signal<{ x: number; y: number } | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly confirmingDrop = signal(false);
  /** How far the plan is zoomed in, and which part of it shows. */
  readonly view = model<PlanView>(FITTED);
  /** The fingers on the plan, by pointer id, where they are (canvas pixels): two of them pinch to zoom. */
  private readonly touches = new Map<number, Point2>();
  /** How the pinch under way began; null while fewer than two fingers are on the plan. */
  private pinch: PinchStart | null = null;
  /** A pan under way, with the right or middle button or Space held: where the pointer was (canvas pixels). */
  private pan: Point2 | null = null;
  /** Whether a pan is under way, for the cursor. */
  protected readonly panning = signal(false);
  /** Whether Space is held while the pointer is over the plan: the left button then moves the plan round. */
  protected readonly spaceHeld = signal(false);
  /** Whether the pointer is over the plan, so Space means moving it round rather than scrolling the page. */
  protected overPlan = false;
  /** Whether the whole plan is in view, as it starts. */
  protected readonly fitted = computed(() => sameView(this.view(), FITTED));
  protected readonly fittedView = FITTED;
  /** A drag under way: painting or taking away squares, or erasing. */
  private drag: { kind: 'squares'; add: boolean; done: Set<number> } | { kind: 'erase' } | null =
    null;
  /** Whether the drag under way has changed the design without passing it on yet. */
  private unsent = false;

  protected readonly hint = computed(() => TOOLS.find((t) => t.id === this.tool())!.hint);
  protected readonly summary = computed(() => {
    const count = rooms(this.local()).length;
    return `${count} ${count === 1 ? 'room' : 'rooms'}`;
  });

  constructor() {
    // Once the canvas has its size: given it after it was drawn on, it would be emptied.
    afterRenderEffect(() => this.draw());
  }

  protected choose(tool: Tool): void {
    this.tool.set(tool);
    this.anchor.set(null);
    this.message.set(null);
  }

  protected floorOf(event: Event): Floor {
    const value = valueOf(event);
    return (value in FLOORS ? value : 'a') as Floor;
  }

  /** Takes the change: remembered for undo when {@code record}, passed on when it changed anything. */
  private change(next: BuildingDesign, record = true): void {
    const current = this.local();
    if (next === current || designText(next) === designText(current)) {
      return;
    }
    if (record) {
      this.past.update((past) => [...past.slice(-99), current]);
      this.future.set([]);
    }
    this.local.set(next);
    // A drag shows each step in the plan, and passes the design on once, when it ends: drawing the building's
    // picture takes a while for a large one.
    if (this.drag) {
      this.unsent = true;
    } else {
      this.changed.emit(next);
    }
  }

  protected undo(): void {
    const past = this.past();
    if (past.length === 0) {
      return;
    }
    this.future.update((future) => [this.local(), ...future]);
    this.past.set(past.slice(0, -1));
    this.local.set(past.at(-1)!);
    this.changed.emit(past.at(-1)!);
  }

  protected redo(): void {
    const [next, ...rest] = this.future();
    if (!next) {
      return;
    }
    this.past.update((past) => [...past, this.local()]);
    this.future.set(rest);
    this.local.set(next);
    this.changed.emit(next);
  }

  protected drop(): void {
    this.confirmingDrop.set(false);
    this.dropped.emit();
  }

  /** The pointer's place on the canvas, in its own pixels (as many as the fitted workspace has). */
  private canvasPoint(event: MouseEvent): Point2 {
    const canvas = this.canvas().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width > 0 ? CANVAS_PX / rect.width : 1;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
  }

  /** The pointer's place in half squares of the workspace, as the plan is zoomed. */
  private pointAt(event: MouseEvent): { x: number; y: number } {
    const c = this.canvasPoint(event);
    const p = planPoint(this.view(), c.x, c.y);
    return { x: p.x / HALF_PX, y: p.y / HALF_PX };
  }

  private snapped(p: { x: number; y: number }): { x: number; y: number } {
    return {
      x: Math.max(0, Math.min(HALVES, Math.round(p.x))),
      y: Math.max(0, Math.min(HALVES, Math.round(p.y))),
    };
  }

  protected onDown(event: PointerEvent): void {
    // The drag goes on, and ends, even when the pointer leaves the plan.
    (event.target as Element).setPointerCapture?.(event.pointerId);
    if (event.pointerType === 'touch') {
      this.touches.set(event.pointerId, this.canvasPoint(event));
      if (this.touches.size >= 2) {
        // A second finger: what the first began ends, and the two pinch and move the plan.
        this.endDrag();
        this.startPinch();
        return;
      }
    }
    if (event.button === 1 || event.button === 2 || (event.button === 0 && this.spaceHeld())) {
      this.pan = this.canvasPoint(event);
      this.panning.set(true);
      return;
    }
    if (event.button !== 0) {
      return;
    }
    this.message.set(null);
    const p = this.pointAt(event);
    const tool = this.tool();
    if (tool === 'squares') {
      const column = Math.floor(p.x / 2);
      const row = Math.floor(p.y / 2);
      this.drag = {
        kind: 'squares',
        add: !inside(this.local(), column * 2, row * 2),
        done: new Set(),
      };
      this.paint(column, row, true);
    } else if (tool === 'erase') {
      this.drag = { kind: 'erase' };
      this.change(eraseAt(this.local(), p.x, p.y, event.shiftKey));
    } else if (tool === 'floor') {
      this.change(fillFloor(this.local(), Math.floor(p.x), Math.floor(p.y), this.floor()));
    } else if (tool === 'hearth') {
      const next = addHearth(this.local(), hearthAt(p.x, p.y));
      if (next) {
        this.change(next);
      } else {
        this.message.set('A hearth goes inside the building, all of it.');
      }
    } else {
      this.place(this.snapped(p));
    }
  }

  protected onMove(event: PointerEvent): void {
    if (this.touches.has(event.pointerId)) {
      this.touches.set(event.pointerId, this.canvasPoint(event));
      if (this.pinch) {
        this.followPinch();
        return;
      }
    }
    if (this.pan) {
      const c = this.canvasPoint(event);
      this.view.set(pannedView(this.view(), c.x - this.pan.x, c.y - this.pan.y, CANVAS_PX));
      this.pan = c;
      return;
    }
    const p = this.pointAt(event);
    this.hover.set(p);
    if (!this.drag || (event.buttons & 1) === 0) {
      return;
    }
    if (this.drag.kind === 'squares') {
      this.paint(Math.floor(p.x / 2), Math.floor(p.y / 2), false);
    } else {
      this.change(eraseAt(this.local(), p.x, p.y, event.shiftKey), false);
    }
  }

  protected onUp(event: PointerEvent): void {
    this.touches.delete(event.pointerId);
    if (this.touches.size < 2) {
      this.pinch = null;
    }
    this.pan = null;
    this.panning.set(false);
    this.endDrag();
  }

  /**
   * Space held over the plan moves it round with the left button, as in most drawing programs (and does not scroll
   * the page then); typed into a field, it is a space.
   */
  protected onSpace(event: KeyboardEvent, down: boolean): void {
    if (event.key !== ' ') {
      return;
    }
    if (!down) {
      this.spaceHeld.set(false);
      return;
    }
    if (this.overPlan && !isTyping(event.target)) {
      event.preventDefault();
      this.spaceHeld.set(true);
    }
  }

  /** Ends the drag under way, passing on what it changed. */
  private endDrag(): void {
    this.drag = null;
    if (this.unsent) {
      this.unsent = false;
      this.changed.emit(this.local());
    }
  }

  /** A right click ends a chain of walls, and the plan has no menu of its own: the right button moves it round. */
  protected onContextMenu(event: Event): void {
    event.preventDefault();
    this.anchor.set(null);
  }

  /**
   * The mouse wheel zooms the plan in or out round the pointer; where it is zoomed as far as it goes, the page
   * scrolls on instead (but a pinch on a trackpad, which comes with Ctrl, never zooms the page).
   */
  protected onWheel(event: WheelEvent): void {
    const c = this.canvasPoint(event);
    const next = wheeledView(this.view(), c.x, c.y, event.deltaY, CANVAS_PX);
    if (event.ctrlKey || !sameView(next, this.view())) {
      event.preventDefault();
    }
    this.view.set(next);
  }

  private startPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    const view = this.view();
    this.pinch = { distance, boardPoint: planPoint(view, middle.x, middle.y), scale: view.scale };
  }

  private followPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    this.view.set(pinchedView(this.pinch!, distance, middle, CANVAS_PX));
  }

  /** Adds the square to the building or takes it away, as the drag began; the first one of a drag is undone alone. */
  private paint(column: number, row: number, first: boolean): void {
    const drag = this.drag;
    if (
      drag?.kind !== 'squares' ||
      column < 0 ||
      row < 0 ||
      column >= WORKSPACE ||
      row >= WORKSPACE
    ) {
      return;
    }
    const key = row * WORKSPACE + column;
    if (drag.done.has(key)) {
      return;
    }
    drag.done.add(key);
    this.change(setSquare(this.local(), column, row, drag.add), first);
  }

  /** A click with the wall or an opening tool: the first end, or the line from the first end to here. */
  private place(p: { x: number; y: number }): void {
    const start = this.anchor();
    if (!start) {
      this.anchor.set(p);
      return;
    }
    const line = straightLine(start, p);
    if (!line) {
      return;
    }
    const kind = OPENING_OF[this.tool()];
    if (!kind) {
      this.change(addWall(this.local(), line));
      // The chain goes on from where this wall ended.
      this.anchor.set(line.y1 === line.y2 ? { x: p.x, y: start.y } : { x: start.x, y: p.y });
      return;
    }
    const next = addOpening(this.local(), line, kind);
    if (next) {
      this.change(next);
      this.anchor.set(null);
    } else {
      this.message.set(
        'Doors, windows and openings go along a wall: the building’s edge or an inner wall.',
      );
    }
  }

  protected onKey(event: KeyboardEvent): void {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if (event.key === 'Escape' || (!mod && this.settings.actionForKey()(event.key) === 'endWall')) {
      if (this.anchor()) {
        event.preventDefault();
        event.stopPropagation();
        this.anchor.set(null);
      }
    }
  }

  // ---- drawing the plan ----

  private draw(): void {
    const design = this.local();
    const anchor = this.anchor();
    const hover = this.hover();
    const tool = this.tool();
    const wallFloor = this.wallFloor();
    const view = this.view();
    const ctx = this.canvas().nativeElement.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#2b2d26';
    ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX);
    // Everything else as the plan is zoomed.
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    // The floors.
    for (let y = 0; y < HALVES; y++) {
      for (let x = 0; x < HALVES; x++) {
        const cell = design.cells[y * HALVES + x] as Floor | '.';
        if (cell !== '.') {
          ctx.fillStyle = FLOOR_TINT[cell === 'a' ? (wallFloor === 'planks' ? 'p' : 'f') : cell];
          ctx.fillRect(x * HALF_PX, y * HALF_PX, HALF_PX, HALF_PX);
        }
      }
    }
    // The grid: half squares faint, squares clearer.
    for (let i = 0; i <= HALVES; i++) {
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      line(ctx, i * HALF_PX + 0.5, 0, i * HALF_PX + 0.5, CANVAS_PX);
      line(ctx, 0, i * HALF_PX + 0.5, CANVAS_PX, i * HALF_PX + 0.5);
    }
    // The walls: round the footprint, and inside it.
    ctx.lineCap = 'square';
    ctx.strokeStyle = '#1a120a';
    ctx.lineWidth = 7;
    for (const run of outline(design)) {
      gridLine(ctx, run.line);
    }
    ctx.strokeStyle = '#3a2614';
    ctx.lineWidth = 5;
    for (const wall of innerWalls(design)) {
      gridLine(ctx, wall);
    }
    ctx.lineCap = 'butt';
    for (const opening of design.openings) {
      ctx.strokeStyle = OPENING_COLOR[opening.kind];
      ctx.lineWidth = opening.kind === 'WINDOW' ? 5 : 8;
      ctx.setLineDash(opening.kind === 'SECRET_DOOR' || opening.kind === 'OPENING' ? [5, 4] : []);
      gridLine(ctx, opening);
    }
    ctx.setLineDash([]);
    // The hearths, over the walls they stand across, with a fire in each fireplace.
    for (const h of design.hearths) {
      ctx.fillStyle = HEARTH_COLOR;
      ctx.fillRect(h.x * HALF_PX + 2, h.y * HALF_PX + 2, SQUARE_PX - 4, SQUARE_PX - 4);
      ctx.strokeStyle = '#1a120a';
      ctx.lineWidth = 2;
      ctx.strokeRect(h.x * HALF_PX + 2, h.y * HALF_PX + 2, SQUARE_PX - 4, SQUARE_PX - 4);
      ctx.fillStyle = FIRE_COLOR;
      for (const side of hearthFires(design, h)) {
        const cx = (h.x + 1 + side.x * 0.6) * HALF_PX;
        const cy = (h.y + 1 + side.y * 0.6) * HALF_PX;
        ctx.beginPath();
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Where the next click goes.
    if (!hover) {
      return;
    }
    if (tool === 'hearth') {
      const h = hearthAt(hover.x, hover.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(h.x * HALF_PX + 1, h.y * HALF_PX + 1, SQUARE_PX - 2, SQUARE_PX - 2);
    } else if (tool === 'squares' || tool === 'floor') {
      const size = tool === 'squares' ? SQUARE_PX : HALF_PX;
      const cell = tool === 'squares' ? 2 : 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        Math.floor(hover.x / cell) * size + 1,
        Math.floor(hover.y / cell) * size + 1,
        size - 2,
        size - 2,
      );
    } else if (tool !== 'erase') {
      const p = this.snapped(hover);
      const color = OPENING_OF[tool] ? OPENING_COLOR[OPENING_OF[tool]!] : '#ffffff';
      if (anchor) {
        const preview = straightLine(anchor, p);
        if (preview) {
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.6;
          ctx.lineWidth = 5;
          gridLine(ctx, preview);
          ctx.globalAlpha = 1;
        }
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x * HALF_PX, p.y * HALF_PX, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function gridLine(
  ctx: CanvasRenderingContext2D,
  l: { x1: number; y1: number; x2: number; y2: number },
): void {
  line(ctx, l.x1 * HALF_PX, l.y1 * HALF_PX, l.x2 * HALF_PX, l.y2 * HALF_PX);
}
