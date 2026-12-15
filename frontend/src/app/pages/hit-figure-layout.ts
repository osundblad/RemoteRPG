import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import {
  fits,
  freeSpot,
  HUMANOID,
  HUMANOID_ROLL,
  HUMANOID_TOTAL,
  Placed,
  SNAP,
} from '../core/hit-figure';
import { HIT_FIGURE_COLUMNS, HIT_FIGURE_ROWS, HitLocation, HitLocationBox } from '../core/models';

/** A box of the figure: a hit location, or Total HP or the roll button after them. */
interface Item extends Placed {
  name: string;
}

/** What is being dragged: a box moved by its body or resized by its corner, from where the pointer went down. */
interface Drag {
  index: number;
  kind: 'move' | 'resize';
  pointerId: number;
  /** Where the pointer went down, in half cells. */
  startCol: number;
  startRow: number;
  start: HitLocationBox;
  box: HitLocationBox;
}

/**
 * GM: places the hit locations as boxes on a grid, so together they form the figure of a body (shown when Ctrl-clicking
 * a PC or NPC to record damage). With {@code total}, Total HP has a box too, which need not touch the body; so may the
 * button that rolls a hit location, which the figure only has when the GM places it. A box is
 * dragged by its body to move it and by its corner to resize it, or with the arrow keys (Shift to resize, Delete to
 * take it off the figure), in steps of half a cell; boxes cannot cover each other.
 */
/** The roll button's name in the figure. */
const ROLL = 'Roll';

@Component({
  selector: 'app-hit-figure-layout',
  template: `
    @if (!readOnly()) {
      <div class="tools">
        <button
          type="button"
          class="small"
          title="Place the locations as a humanoid, in the order of the default list (legs, abdomen, chest, arms, head)"
          [disabled]="!locations().length"
          (click)="humanoid()"
        >
          Humanoid
        </button>
        <button
          type="button"
          class="small"
          [disabled]="!placedCount()"
          (click)="emit(items().map(() => null))"
        >
          Clear figure
        </button>
      </div>
    }
    <div
      #grid
      class="grid"
      role="group"
      aria-label="Figure of the hit locations"
      [style.grid-template-columns]="'repeat(' + columns * 2 + ', calc(var(--cell) / 2))'"
      [style.grid-template-rows]="'repeat(' + rows * 2 + ', calc(var(--cell) / 2))'"
    >
      @for (item of items(); track $index; let i = $index) {
        @if (boxOf(i); as box) {
          <div
            class="box"
            [class.extra]="i >= locations().length"
            [class.dragging]="drag()?.index === i"
            [class.blocked]="drag()?.index === i && !dragFits()"
            [style.grid-column]="box.x * 2 + 1 + ' / span ' + box.w * 2"
            [style.grid-row]="box.y * 2 + 1 + ' / span ' + box.h * 2"
          >
            @if (readOnly()) {
              <span class="body" [title]="item.name">{{ item.name || '?' }}</span>
            } @else {
              <button
                type="button"
                class="body"
                [attr.aria-label]="
                  (item.name || 'Location') +
                  ': column ' +
                  (box.x + 1) +
                  ', row ' +
                  (box.y + 1) +
                  ', ' +
                  box.w +
                  ' by ' +
                  box.h
                "
                title="Drag to move; arrow keys move, Shift+arrow keys resize, Delete takes it off the figure"
                (pointerdown)="start($event, i, 'move')"
                (pointermove)="move($event)"
                (pointerup)="end($event)"
                (pointercancel)="cancel()"
                (keydown)="key($event, i)"
              >
                {{ item.name || '?' }}
              </button>
              <span
                class="corner"
                aria-hidden="true"
                title="Drag to resize"
                (pointerdown)="start($event, i, 'resize')"
                (pointermove)="move($event)"
                (pointerup)="end($event)"
                (pointercancel)="cancel()"
              ></span>
            }
          </div>
        }
      }
    </div>
    @if (unplaced().length && !readOnly()) {
      <p class="unplaced">
        Not in the figure:
        @for (u of unplaced(); track u.index) {
          <button
            type="button"
            class="small"
            [attr.aria-label]="'Place ' + u.name"
            title="Place it in the first free spot"
            (click)="place(u.index)"
          >
            + {{ u.name }}
          </button>
        }
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
      margin: var(--space-xs) 0 var(--space-md);
      --cell: 2.35rem;
    }
    .tools {
      display: flex;
      gap: var(--space-sm);
      margin-bottom: 0.4rem;
    }
    .grid {
      display: grid;
      width: max-content;
      gap: 0;
      background-color: var(--inset);
      /* Lines around the cells, and fainter ones (fainter than any tint) through their middles. */
      background-image:
        linear-gradient(var(--tint) 1px, transparent 1px),
        linear-gradient(90deg, var(--tint) 1px, transparent 1px),
        linear-gradient(#ffffff08 1px, transparent 1px),
        linear-gradient(90deg, #ffffff08 1px, transparent 1px);
      background-size:
        var(--cell) var(--cell),
        var(--cell) var(--cell),
        calc(var(--cell) / 2) calc(var(--cell) / 2),
        calc(var(--cell) / 2) calc(var(--cell) / 2);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      touch-action: none;
    }
    .box {
      position: relative;
      margin: 2px;
      min-width: 0;
      min-height: 0;
    }
    .body {
      width: 100%;
      height: 100%;
      padding: var(--space-2xs);
      border-radius: var(--radius);
      font-size: var(--text-xs);
      line-height: 1.1;
      overflow: hidden;
      overflow-wrap: anywhere;
      cursor: grab;
      touch-action: none;
    }
    /* A box only shown looks as the buttons do, but takes no pointer. */
    span.body {
      display: block;
      background: var(--field);
      border: 1px solid var(--border);
      cursor: default;
    }
    .extra .body {
      border: 1px dashed var(--muted);
    }
    .dragging .body {
      cursor: grabbing;
      outline: 2px solid var(--accent);
    }
    .blocked .body {
      outline-color: var(--error);
    }
    .corner {
      position: absolute;
      right: 1px;
      bottom: 1px;
      width: 10px;
      height: 10px;
      border-right: 2px solid var(--muted);
      border-bottom: 2px solid var(--muted);
      border-bottom-right-radius: 6px;
      cursor: nwse-resize;
      touch-action: none;
    }
    .unplaced {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
      margin: 0.4rem 0 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .small {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
  `,
})
export class HitFigureLayout {
  readonly locations = input.required<readonly HitLocation[]>();
  /** Whether Total HP is used, and so has a box of its own. */
  readonly total = input(false);
  readonly totalBox = input<HitLocationBox | null>(null);
  /** Where the roll button is; null when the figure has none. */
  readonly rollBox = input<HitLocationBox | null>(null);
  /** Whether the figure is only shown, as to the viewers of a public table project: nothing to drag or place. */
  readonly readOnly = input(false);
  /** The new boxes, one per location in the same order (null: not in the figure). */
  readonly boxesChange = output<(HitLocationBox | null)[]>();
  readonly totalBoxChange = output<HitLocationBox | null>();
  readonly rollBoxChange = output<HitLocationBox | null>();

  protected readonly columns = HIT_FIGURE_COLUMNS;
  protected readonly rows = HIT_FIGURE_ROWS;
  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');
  protected readonly drag = signal<Drag | null>(null);

  /** The locations, then Total HP when it is used, then the roll button. */
  protected readonly items = computed<Item[]>(() => {
    const items: Item[] = this.locations().map((l) => ({ name: l.name.trim(), box: l.box }));
    if (this.total()) {
      items.push({ name: 'Total HP', box: this.totalBox() });
    }
    return [...items, { name: ROLL, box: this.rollBox() }];
  });
  /** Where the roll button is among the items. */
  private readonly rollIndex = computed(() => this.items().length - 1);
  protected readonly placedCount = computed(() => this.items().filter((l) => l.box).length);
  protected readonly unplaced = computed(() =>
    this.items()
      .map((l, index) => ({ index, name: l.name || 'Unnamed', box: l.box }))
      .filter((l) => !l.box),
  );
  protected readonly dragFits = computed(() => {
    const drag = this.drag();
    return !drag || fits(drag.box, this.items(), drag.index);
  });

  /** The box shown for an item: while dragged, where it would go. */
  protected boxOf(index: number): HitLocationBox | null {
    const drag = this.drag();
    return drag?.index === index ? drag.box : this.items()[index].box;
  }

  /** Emits the boxes of the items, in the order of {@link items}. */
  protected emit(boxes: (HitLocationBox | null)[]): void {
    const count = this.locations().length;
    this.boxesChange.emit(boxes.slice(0, count));
    if (this.total() && boxes[count] !== this.totalBox()) {
      this.totalBoxChange.emit(boxes[count] ?? null);
    }
    const roll = boxes[this.rollIndex()] ?? null;
    if (roll !== this.rollBox()) {
      this.rollBoxChange.emit(roll);
    }
  }

  private withBox(index: number, box: HitLocationBox | null): (HitLocationBox | null)[] {
    return this.items().map((l, i) => (i === index ? box : l.box));
  }

  /**
   * The default layout for the first seven locations, with Total HP in the corner beside the head and the roll button,
   * when the figure has one, in the other corner; any other location keeps its box where it still fits.
   */
  protected humanoid(): void {
    const count = this.locations().length;
    const boxes: (HitLocationBox | null)[] = this.items().map((_, i) =>
      i < count ? (HUMANOID[i] ?? null) : null,
    );
    const placed: Placed[] = boxes.map((box) => ({ box }));
    if (this.total() && fits(HUMANOID_TOTAL, placed, count)) {
      boxes[count] = HUMANOID_TOTAL;
      placed[count] = { box: HUMANOID_TOTAL };
    }
    const roll = this.rollIndex();
    if (this.rollBox() && fits(HUMANOID_ROLL, placed, roll)) {
      boxes[roll] = HUMANOID_ROLL;
      placed[roll] = { box: HUMANOID_ROLL };
    }
    this.items().forEach((l, i) => {
      if (!boxes[i] && l.box && fits(l.box, placed, i)) {
        boxes[i] = l.box;
        placed[i] = { box: l.box };
      }
    });
    this.emit(boxes);
  }

  protected place(index: number): void {
    const items = this.items();
    const box = freeSpot(2, 2, items) ?? freeSpot(1, 1, items);
    if (box) {
      this.emit(this.withBox(index, box));
    }
  }

  /** The half cell under the pointer. */
  private cell(event: PointerEvent): { col: number; row: number } {
    const rect = this.grid().nativeElement.getBoundingClientRect();
    const size = (rect.width / HIT_FIGURE_COLUMNS) * SNAP || 1;
    return {
      col: Math.floor((event.clientX - rect.left) / size),
      row: Math.floor((event.clientY - rect.top) / size),
    };
  }

  protected start(event: PointerEvent, index: number, kind: Drag['kind']): void {
    const box = this.items()[index].box;
    if (event.button !== 0 || !box) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const { col, row } = this.cell(event);
    this.drag.set({
      index,
      kind,
      pointerId: event.pointerId,
      startCol: col,
      startRow: row,
      start: box,
      box,
    });
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const { col, row } = this.cell(event);
    const dx = (col - drag.startCol) * SNAP;
    const dy = (row - drag.startRow) * SNAP;
    const s = drag.start;
    const box =
      drag.kind === 'move'
        ? {
            ...s,
            x: Math.min(HIT_FIGURE_COLUMNS - s.w, Math.max(0, s.x + dx)),
            y: Math.min(HIT_FIGURE_ROWS - s.h, Math.max(0, s.y + dy)),
          }
        : {
            ...s,
            w: Math.min(HIT_FIGURE_COLUMNS - s.x, Math.max(1, s.w + dx)),
            h: Math.min(HIT_FIGURE_ROWS - s.y, Math.max(1, s.h + dy)),
          };
    this.drag.set({ ...drag, box });
  }

  /** Drops the box where it is, if it fits there; otherwise it goes back. */
  protected end(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    this.drag.set(null);
    const same =
      drag.box.x === drag.start.x &&
      drag.box.y === drag.start.y &&
      drag.box.w === drag.start.w &&
      drag.box.h === drag.start.h;
    if (!same && fits(drag.box, this.items(), drag.index)) {
      this.emit(this.withBox(drag.index, drag.box));
    }
  }

  protected cancel(): void {
    this.drag.set(null);
  }

  protected key(event: KeyboardEvent, index: number): void {
    const box = this.items()[index].box;
    if (!box) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.emit(this.withBox(index, null));
      return;
    }
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-SNAP, 0],
      ArrowRight: [SNAP, 0],
      ArrowUp: [0, -SNAP],
      ArrowDown: [0, SNAP],
    };
    const delta = step[event.key];
    if (!delta) {
      return;
    }
    event.preventDefault();
    const [dx, dy] = delta;
    const next = event.shiftKey
      ? { ...box, w: box.w + dx, h: box.h + dy }
      : { ...box, x: box.x + dx, y: box.y + dy };
    if (fits(next, this.items(), index)) {
      this.emit(this.withBox(index, next));
    }
  }
}
