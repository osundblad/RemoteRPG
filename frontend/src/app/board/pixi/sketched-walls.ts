import rough from 'roughjs';
import type { Op } from 'roughjs/bin/core';
import type { Floor, Wall, WallCap } from '../../core/models';
import { isOpening, straightWalls } from '../../core/walls';
import { HATCH_WIDTH, hatching } from './hatching';
import { LineCap, LineEnds, PencilLine, polylines } from './pencil';
import type { Rect } from '../rect';
import { edgeSeed, SKETCH } from './sketched-grid';
import { colorNumber } from '../color';
import {
  contrastTone,
  DEFAULT_WALL_WIDTHS,
  doorColor,
  doorRectangle,
  hiddenSecretColor,
  isUndrawn,
  openingEnds,
  SECRET_COLOR,
  wallChains,
  wallColor,
  wallWidth,
  WallWidths,
  windowColor,
  windowThickness,
} from './wall-shapes';

/** How wide the outline of a door or window is drawn, in map pixels. */
const PENCIL_OUTLINE_WIDTH = 2;
/** How wide the fine lines are drawn: a closed door's hatching, a window's pane or slats, in map pixels. */
const PENCIL_FINE_WIDTH = 1.2;
/** How far apart a closed door's hatching is, in map pixels. */
const HATCH_GAP = 3;
/** The dashes of a hidden secret door, in map pixels, as on the board. */
const DASH = 12;
const GAP = 9;
/** Slats across a closed window, as on the board. */
const WINDOW_SLAT_SPACING = 8;

/** Rough.js's random numbers; seeded per line, so the same wall is drawn alike in every picture. */
const generator = rough.generator();

/** The pencil lines of one color. */
export interface PencilColor {
  color: number;
  lines: PencilLine[];
}

/** The points of Rough.js's sketch of the line through {@code points}, its corners kept where they are. */
function sketchedPath(points: readonly number[]): number[] {
  const path: number[] = [];
  for (let k = 2; k < points.length; k += 2) {
    const [x1, y1, x2, y2] = points.slice(k - 2, k + 2);
    const ops = generator.line(x1, y1, x2, y2, {
      ...SKETCH,
      preserveVertices: true,
      seed: edgeSeed([x1, y1, x2, y2]),
    }).sets[0].ops;
    const [line] = polylines(ops);
    path.push(...(k === 2 ? line : line.slice(2)));
  }
  return path;
}

/** The lines of Rough.js's sketch of the closed shape through {@code corners} (x0, y0, ...), one per side. */
function sketchedOutline(corners: readonly number[]): number[][] {
  return polylines(drawable(corners, {}).filter((op) => op.op !== 'lineTo'));
}

/** Rough.js's hatching inside the closed shape through {@code corners}: its strokes, one per hatch line. */
function sketchedHatching(corners: readonly number[]): number[][] {
  return polylines(
    drawable(corners, {
      fill: '#000',
      fillStyle: 'hachure',
      hachureGap: HATCH_GAP,
      disableMultiStrokeFill: true,
      stroke: 'none',
    }),
  );
}

/** Rough.js's steps for the polygon through {@code corners}, with these options over the grid's. */
function drawable(corners: readonly number[], options: object): Op[] {
  const pairs: [number, number][] = [];
  for (let k = 0; k < corners.length; k += 2) {
    pairs.push([corners[k], corners[k + 1]]);
  }
  return generator
    .polygon(pairs, { ...SKETCH, ...options, seed: edgeSeed(corners) })
    .sets.flatMap((set) => set.ops);
}

/** The dashes of a hidden secret door from (x1, y1) to (x2, y2), each a line, as on the board. */
function dashes(x1: number, y1: number, x2: number, y2: number): number[][] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const lines: number[][] = [];
  for (let at = 0; at < length; at += DASH + GAP) {
    const end = Math.min(at + DASH, length);
    const point = (d: number) => [x1 + ((x2 - x1) * d) / length, y1 + ((y2 - y1) * d) / length];
    lines.push([...point(at), ...point(end)]);
  }
  return lines;
}

/** Whether the line's points come within {@code margin} of the area. */
function near(points: readonly number[], area: Rect, margin: number): boolean {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < points.length; k += 2) {
    left = Math.min(left, points[k]);
    right = Math.max(right, points[k]);
    top = Math.min(top, points[k + 1]);
    bottom = Math.max(bottom, points[k + 1]);
  }
  return (
    right >= area.x - margin &&
    left <= area.x + area.width + margin &&
    bottom >= area.y - margin &&
    top <= area.y + area.height + margin
  );
}

/**
 * The rectangles of the doors (revealed secret doors too) and windows, as drawn (x0, y0, ... four corners in map
 * pixels): where the pencil grid is rubbed out, as the board's filled doors and windows hide the grid.
 */
export function wallOpenings(walls: readonly Wall[], doorThickness: number): number[][] {
  return walls.filter(isOpening).map((w) =>
    doorRectangle(
      w.x1,
      w.y1,
      w.x2,
      w.y2,
      w.kind === 'WINDOW' ? windowThickness(doorThickness) : doorThickness,
      // A window touches the walls; a door sits apart from them.
      w.kind === 'WINDOW' ? 0 : undefined,
    ),
  );
}

/** The pencil's end for a wall's: round when the wall has none of its own. */
function pencilCap(cap: WallCap | undefined): LineCap {
  return cap === 'BUTT' ? 'butt' : cap === 'SQUARE' ? 'square' : 'round';
}

/**
 * The walls, doors and windows as a hand draws them in pencil, by color, as the board shows them to the viewer (see
 * {@link WallLayer}), only those near {@code area}: plain walls of a color, thickness and ends joined end to end (see
 * {@link wallChains}), each run one line around its corners, as wide as the board draws them ({@code widths}), its free
 * ends as the walls' are but cut flat where they run on into a door or window (see {@link openingEnds}); a hidden
 * secret door as dashes as wide as the wall it hides in, ending like it; a door as a rectangle in its opening, a little
 * apart from the walls as on the board, and as thick as the GM chose, hatched when closed (a revealed secret door outlined in purple, with a purple diamond); a window as a thin
 * rectangle the whole length of its opening, touching the walls, with a pane line when open, slats across when closed.
 * All with a firm hand. With {@code floors} (what is room), the rock outside the thin walls that bound a room is
 * hatched, as on Dyson Logos's maps (see {@link hatching}), in quick strokes.
 */
export function sketchedWalls(
  drawn: readonly Wall[],
  doorThickness: number,
  isGm: boolean,
  area: Rect,
  widths: WallWidths = DEFAULT_WALL_WIDTHS,
  floors: readonly Floor[] = [],
  hatchingColor: string | null = null,
): PencilColor[] {
  const walls = straightWalls(drawn);
  const byColor = new Map<number, PencilLine[]>();
  /** Adds the lines near the area, as wide as {@code width} and drawn as {@code style} says. */
  const put = (
    color: number,
    width: number,
    style: Pick<PencilLine, 'firm' | 'cap'>,
    lines: readonly (readonly number[])[],
  ) => {
    const kept = lines.filter((points) => points.length >= 4 && near(points, area, width));
    if (kept.length) {
      byColor.set(color, [
        ...(byColor.get(color) ?? []),
        ...kept.map((points) => ({ points, width, ...style })),
      ]);
    }
  };
  // Walls, doors and windows are drawn with a firm hand, right to their ends; walls (and the dashes of a hidden secret
  // door, which looks like one) end as theirs do.
  const add = (color: number, width: number, ...lines: readonly (readonly number[])[]) =>
    put(color, width, { firm: true }, lines);
  const addWall = (
    color: number,
    width: number,
    cap: LineCap | LineEnds,
    ...lines: readonly (readonly number[])[]
  ) => put(color, width, { firm: true, cap }, lines);
  // A wall's end at a door or window is cut flat for it, whatever the wall's ends.
  const atOpening = openingEnds(walls);

  // The rock outside the thin walls that bound a room, hatched in the color of the wall it lies along: quick strokes.
  const chosen = hatchingColor === null ? null : colorNumber(hatchingColor);
  for (const { color, strokes } of hatching(
    walls,
    floors,
    area,
    (w) => chosen ?? wallColor(w, isGm).color,
  )) {
    put(color, HATCH_WIDTH, {}, strokes);
  }

  // The plain walls by color, width and ends: only walls alike are drawn as one run.
  const plain = new Map<
    string,
    { color: number; width: number; cap: WallCap | undefined; segments: number[][] }
  >();
  for (const wall of walls) {
    const { x1, y1, x2, y2 } = wall;
    if (wall.kind === 'WALL' && isUndrawn(wall)) {
      continue; // wholly see-through on the board, so not drawn here either
    }
    if (wall.kind === 'WALL') {
      const { color } = wallColor(wall, isGm);
      const width = wallWidth(wall.thickness, widths);
      const cap = wall.cap ?? 'ROUND';
      const key = `${color}/${width}/${cap}`;
      const run = plain.get(key) ?? { color, width, cap, segments: [] };
      run.segments.push([x1, y1, x2, y2]);
      plain.set(key, run);
    } else if (wall.kind === 'SECRET_DOOR' && !wall.revealed) {
      addWall(
        hiddenSecretColor(wall),
        wallWidth(wall.thickness, widths),
        pencilCap(wall.cap),
        ...dashes(x1, y1, x2, y2).map(sketchedPath),
      );
    } else if (wall.kind === 'WINDOW') {
      const color = windowColor(wall);
      // The whole length of its opening, touching the walls, as on the board.
      const c = doorRectangle(x1, y1, x2, y2, windowThickness(doorThickness), 0);
      add(color, PENCIL_OUTLINE_WIDTH, ...sketchedOutline(c));
      if (wall.doorOpen) {
        const pane = [(c[0] + c[6]) / 2, (c[1] + c[7]) / 2, (c[2] + c[4]) / 2, (c[3] + c[5]) / 2];
        add(color, PENCIL_FINE_WIDTH, sketchedPath(pane));
      } else {
        const slats = Math.max(
          2,
          Math.round(Math.hypot(c[2] - c[0], c[3] - c[1]) / WINDOW_SLAT_SPACING),
        );
        const lines = Array.from({ length: slats - 1 }, (_, i) => {
          const t = (i + 1) / slats;
          return sketchedPath([
            c[0] + (c[2] - c[0]) * t,
            c[1] + (c[3] - c[1]) * t,
            c[6] + (c[4] - c[6]) * t,
            c[7] + (c[5] - c[7]) * t,
          ]);
        });
        add(contrastTone(color), PENCIL_FINE_WIDTH, ...lines);
      }
    } else {
      const color = doorColor(wall);
      const c = doorRectangle(x1, y1, x2, y2, doorThickness);
      const secret = wall.kind === 'SECRET_DOOR';
      add(secret ? SECRET_COLOR : color, PENCIL_OUTLINE_WIDTH, ...sketchedOutline(c));
      if (!wall.doorOpen) {
        add(color, PENCIL_FINE_WIDTH, ...sketchedHatching(c));
      }
      if (secret) {
        const cx = (c[0] + c[2] + c[4] + c[6]) / 4;
        const cy = (c[1] + c[3] + c[5] + c[7]) / 4;
        const r = Math.max(5, doorThickness * 0.45);
        add(
          SECRET_COLOR,
          PENCIL_OUTLINE_WIDTH,
          ...sketchedOutline([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]),
        );
      }
    }
  }
  for (const { color, width, cap, segments } of plain.values()) {
    for (const chain of wallChains(segments)) {
      const n = chain.length;
      const ends: LineEnds = [
        atOpening(chain[0], chain[1], chain[2], chain[3]) ? 'butt' : pencilCap(cap),
        atOpening(chain[n - 2], chain[n - 1], chain[n - 4], chain[n - 3]) ? 'butt' : pencilCap(cap),
      ];
      addWall(color, width, ends, sketchedPath(chain));
    }
  }
  return [...byColor].map(([color, lines]) => ({ color, lines }));
}
