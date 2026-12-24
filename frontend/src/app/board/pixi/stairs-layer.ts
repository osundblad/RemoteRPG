import { Container, Graphics, Text } from 'pixi.js';
import type { MapObject } from '../../core/models';
import type { Point } from '../../core/point';
import { insideObject } from '../geometry';
import { sizeOf } from '../../core/token-size';
import { isOnlyStairs, isStairs, WayChoice, waysOf } from '../stairs-ways';
import type { RenderState } from './board-api';
import { BoardContext, GRID_SIZE, tokenRadius } from './board-context';

/** The outline and arrows of stairs that work, and of those the GM has yet to give a match. */
export const STAIRS_COLOR = 0x7dd3fc;
export const UNMATCHED_COLOR = 0xf59e0b;
const PLATE_COLOR = 0x111827;
/** An arrow's height, in board pixels. */
const ARROW = 22;
/** The letters' height, in screen pixels. */
const LETTERS = 13;

/** The labels of what is drawn, among the layer's children. */
export const STAIRS_OUTLINE_LABEL = 'stairs-outline';
export const STAIRS_PLATE_LABEL = 'stairs-plate';
export const STAIRS_FOOT_LABEL = 'stairs-foot';

/**
 * The signs of stairs, over the map and beneath the tokens: those that work light up while the viewer drags a PC or
 * NPC, and the ones under the pointer with Move. For the GM every stairs' tags show while the + Stairs tool is in hand,
 * amber without a match, and those that show nothing of themselves always have theirs, to find them by.
 */
export class StairsLayer {
  readonly layer = new Container();
  private dragging = false;
  private hoveredId: string | null = null;
  private inHand: { foot: Point | null } | null = null;
  /** What was drawn last, so that nothing is drawn anew for a state that changes nothing here. */
  private drawn = '';

  constructor(private readonly board: BoardContext) {
    this.layer.eventMode = 'none';
  }

  /** The state changed, or the zoom, which the letters keep their size at. */
  sync(): void {
    this.draw();
  }

  /** The viewer began or ended dragging a PC or NPC. */
  setDragging(dragging: boolean): void {
    if (dragging !== this.dragging) {
      this.dragging = dragging;
      this.draw();
    }
  }

  /** The + Stairs tool is in hand, with the foot clicked; null when it is not. */
  setInHand(inHand: { foot: Point | null } | null): void {
    this.inHand = inHand;
    this.draw();
  }

  /** The pointer is at the point with Move (null: elsewhere), on no PC or NPC. Tells the page of other stairs under it. */
  hover(at: Point | null): void {
    const id = at ? (this.workingAt(at)?.id ?? null) : null;
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.board.callbacks.hoverStairs(id);
      this.draw();
    }
  }

  private workingAt(at: Point): MapObject | undefined {
    const state = this.board.state();
    if (
      !state ||
      state.tokens.some((t) => Math.hypot(t.x - at.x, t.y - at.y) <= tokenRadius(sizeOf(t)))
    ) {
      return undefined;
    }
    // The topmost: the map keeps them bottom first.
    return state.objects
      .filter(
        (o) => isStairs(o) && insideObject(o, at.x, at.y, GRID_SIZE) && this.works(o, state).length,
      )
      .at(-1);
  }

  private works(object: MapObject, state: RenderState): WayChoice[] {
    return waysOf(object, state.objects, state.isGm).filter((w) => w.works);
  }

  private draw(): void {
    const state = this.board.state();
    const scale = this.board.view.scale;
    const tags = !!this.inHand && !!state?.isGm;
    const shown = (state?.objects ?? []).filter(isStairs).flatMap((object) => {
      const ways = waysOf(object, state!.objects, state!.isGm);
      const works = ways.some((w) => w.works);
      const lit = !tags && works && (this.dragging || object.id === this.hoveredId);
      const plate = tags || (state!.isGm && isOnlyStairs(object));
      return ways.length && (lit || plate) ? [{ object, ways, works, lit, plate }] : [];
    });
    const foot = tags ? this.inHand?.foot : null;
    const key = JSON.stringify([
      shown.map(({ object: o, ...rest }) => [
        o.id,
        o.x,
        o.y,
        o.width,
        o.height,
        o.rotation,
        o.round,
        rest,
      ]),
      foot,
      shown.some((s) => s.plate) ? scale : 0,
    ]);
    if (key === this.drawn) {
      return;
    }
    this.drawn = key;
    this.layer.removeChildren().forEach((child) => child.destroy({ children: true }));
    for (const { object, ways, works, lit } of shown) {
      if (tags || lit) {
        this.layer.addChild(outline(object, works ? STAIRS_COLOR : UNMATCHED_COLOR));
      }
      this.layer.addChild(
        lit
          ? arrows(
              object,
              ways.filter((w) => w.works),
            )
          : tagPlate(object, ways, scale),
      );
    }
    if (foot) {
      const ring = new Graphics({ label: STAIRS_FOOT_LABEL })
        .circle(0, 0, GRID_SIZE / 2)
        .fill({ color: STAIRS_COLOR, alpha: 0.25 })
        .stroke({ width: 3, color: STAIRS_COLOR });
      ring.position.set(foot.x, foot.y);
      this.layer.addChild(ring);
    }
    this.board.requestRender();
  }
}

/** A soft line around the stairs, turned as they are. */
function outline(object: MapObject, color: number): Graphics {
  const width = object.width * GRID_SIZE;
  const height = object.height * GRID_SIZE;
  const line = new Graphics({ label: STAIRS_OUTLINE_LABEL });
  if (object.round) {
    line.circle(0, 0, width / 2);
  } else {
    line.roundRect(-width / 2, -height / 2, width, height, 6);
  }
  line.fill({ color, alpha: 0.15 }).stroke({ width: 3, color, alpha: 0.9 });
  line.position.set(object.x, object.y);
  line.angle = object.rotation;
  return line;
}

/** A chevron for each way in the middle of the stairs, pointing up or down the screen however they are turned. */
function arrows(object: MapObject, ways: readonly WayChoice[]): Graphics {
  const marks = new Graphics({ label: STAIRS_OUTLINE_LABEL });
  ways.forEach((choice, i) => {
    const x = (i - (ways.length - 1) / 2) * (ARROW + 6);
    const tip = choice.way === 'UP' ? -ARROW / 4 : ARROW / 4;
    marks
      .moveTo(x - ARROW / 2, -tip)
      .lineTo(x, tip)
      .lineTo(x + ARROW / 2, -tip);
  });
  marks.stroke({ width: 8, color: PLATE_COLOR, alpha: 0.6, cap: 'round', join: 'round' });
  ways.forEach((choice, i) => {
    const x = (i - (ways.length - 1) / 2) * (ARROW + 6);
    const tip = choice.way === 'UP' ? -ARROW / 4 : ARROW / 4;
    marks
      .moveTo(x - ARROW / 2, -tip)
      .lineTo(x, tip)
      .lineTo(x + ARROW / 2, -tip);
  });
  marks.stroke({ width: 4, color: STAIRS_COLOR, cap: 'round', join: 'round' });
  marks.position.set(object.x, object.y);
  return marks;
}

/** The tags of the stairs, each with the way it goes, as large on the screen at any zoom. */
function tagPlate(object: MapObject, ways: readonly WayChoice[], scale: number): Container {
  const plate = new Container({ label: STAIRS_PLATE_LABEL });
  const words = ways.map(
    (choice) =>
      new Text({
        text: `${choice.way === 'UP' ? '\u2191' : '\u2193'}${choice.tag}`,
        style: {
          fontFamily: 'system-ui, sans-serif',
          fontSize: LETTERS,
          fontWeight: '700',
          fill: choice.works ? STAIRS_COLOR : UNMATCHED_COLOR,
        },
      }),
  );
  let width = 0;
  for (const word of words) {
    word.position.set(width, 0);
    width += word.width + 6;
  }
  const height = Math.max(0, ...words.map((w) => w.height));
  plate.addChild(
    new Graphics().roundRect(-5, -3, width + 4, height + 6, 5).fill({
      color: PLATE_COLOR,
      alpha: 0.85,
    }),
    ...words,
  );
  plate.pivot.set((width - 6) / 2, height / 2);
  plate.position.set(object.x, object.y);
  plate.scale.set(1 / scale);
  return plate;
}
