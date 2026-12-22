import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { SQUARE_PX } from '../../board/board-growth';
import {
  alongTheGrid,
  linedUp,
  MAX_IMAGE_OFFSET,
  MAX_SCALE_PERCENT,
  MIN_SCALE_PERCENT,
  PicturePlacement,
  stepsGuess,
} from '../../board/line-up';
import type { BoardPoint } from '../../board/distances';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { isHexes } from '../../core/hexes';
import { NoticeService } from '../../ui/notices';

/**
 * Where Line up the grid... has got to: waiting for the click on the middle of a square or hex of the picture, then
 * for the one on another far away, then for how many squares or hexes apart they are. {@code problem} says why the
 * last answer could not be used.
 */
export type LineUpState =
  | { step: 'first' }
  | { step: 'second'; first: BoardPoint; problem: string | null }
  | {
      step: 'count';
      first: BoardPoint;
      second: BoardPoint;
      guess: number;
      problem: string | null;
    };

/**
 * GM: Line up the grid..., which scales and moves the shown map's picture so the grid lies on the one drawn in it. The
 * GM clicks the middles of two of the picture's squares or hexes along a straight line and says how many apart they
 * are; the picture's scale and offset are then set, and a notice offers Undo, which puts them back. Another map, the
 * picture gone or the player view ends it. Provided by the board page.
 */
@Injectable()
export class GridLineUp {
  private readonly store = inject(BoardStore);
  private readonly mapCommands = inject(MapCommands);
  private readonly notices = inject(NoticeService);

  readonly state = signal<LineUpState | null>(null);
  /** Whether the board takes the GM's clicks as the middles of the picture's squares or hexes. */
  readonly picking = computed(() => {
    const step = this.state()?.step;
    return step === 'first' || step === 'second';
  });
  /** The map being lined up. */
  private mapId: string | null = null;

  constructor() {
    effect(() => {
      const map = this.store.activeMap();
      const gm = this.store.seesAsGm();
      untracked(() => {
        if (this.state() && (!gm || !map?.mapImageId || map.id !== this.mapId)) {
          this.cancel();
        }
      });
    });
  }

  /** Starts lining up the shown map's grid with its picture: the board waits for the first click. */
  start(): void {
    const map = this.store.activeMap();
    if (map?.mapImageId && this.store.seesAsGm()) {
      this.mapId = map.id;
      this.state.set({ step: 'first' });
    }
  }

  /** A click on the board while picking: the middle of the first square or hex, then of the second. */
  pick(at: BoardPoint): void {
    const state = this.state();
    const hexes = isHexes(this.store.activeMap()?.gridShape);
    if (state?.step === 'first') {
      this.state.set({ step: 'second', first: at, problem: null });
    } else if (state?.step === 'second') {
      const shape = this.store.activeMap()?.gridShape ?? 'SQUARES';
      if (Math.hypot(at.x - state.first.x, at.y - state.first.y) < SQUARE_PX / 2) {
        this.state.set({
          ...state,
          problem: `That is the ${hexes ? 'hex' : 'square'} clicked first: click one far away.`,
        });
      } else if (!alongTheGrid(shape, state.first, at)) {
        this.state.set({
          ...state,
          problem: hexes
            ? 'That one is not on a straight line of hexes from the first: click one along a line through their sides.'
            : 'That one is not in the same row or column as the first: click one straight across or down.',
        });
      } else {
        this.state.set({
          step: 'count',
          first: state.first,
          second: at,
          guess: stepsGuess(state.first, at),
          problem: null,
        });
      }
    }
  }

  /** Stops lining up, leaving the picture as it is. */
  cancel(): void {
    this.state.set(null);
    this.mapId = null;
  }

  /** The GM said how many squares or hexes apart the two clicks are: the picture is scaled and moved to match. */
  finish(steps: number): void {
    const state = this.state();
    const map = this.store.activeMap();
    if (state?.step !== 'count' || !map || map.id !== this.mapId) {
      return;
    }
    const cells = isHexes(map.gridShape) ? 'hexes' : 'squares';
    if (!Number.isInteger(steps) || steps < 1) {
      this.state.set({
        ...state,
        problem: `Type how many ${cells} apart they are, a whole number.`,
      });
      return;
    }
    const before: PicturePlacement = {
      scale: map.imageScale,
      offsetX: map.imageOffsetX,
      offsetY: map.imageOffsetY,
    };
    const after = linedUp(before, state.first, state.second, steps, map.gridShape ?? 'SQUARES');
    const percent = Math.round(after.scale * 1e4) / 100;
    if (percent < MIN_SCALE_PERCENT || percent > MAX_SCALE_PERCENT) {
      this.state.set({
        ...state,
        problem: `That needs a scale of ${percent}%; the scale can be ${MIN_SCALE_PERCENT}% to ${MAX_SCALE_PERCENT}%.`,
      });
      return;
    }
    if (Math.abs(after.offsetX) > MAX_IMAGE_OFFSET || Math.abs(after.offsetY) > MAX_IMAGE_OFFSET) {
      this.state.set({ ...state, problem: 'That moves the picture further than it can go.' });
      return;
    }
    this.place(map.id, after);
    this.cancel();
    this.notices.info(`${map.name}'s picture is lined up with the grid now (scale ${percent}%).`, {
      label: 'Undo',
      run: () => this.place(map.id, before),
    });
  }

  /** Gives a map's picture a scale and offset. */
  private place(mapId: string, placement: PicturePlacement): void {
    this.mapCommands.setImageScale(placement.scale, mapId);
    this.mapCommands.setImageOffset(placement.offsetX, placement.offsetY, mapId);
  }
}
