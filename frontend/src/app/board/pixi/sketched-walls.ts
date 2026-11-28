import rough from 'roughjs';
import type { Op } from 'roughjs/bin/core';
import type { Floor, Wall } from '../../core/models';
import { HATCH_WIDTH, hatching } from './hatching';
import { LineCap, MapRect, PencilLine, polylines } from './pencil';
import { edgeSeed, SKETCH } from './sketched-grid';
import {
  contrastTone,
  DEFAULT_WALL_WIDTHS,
  doorColor,
  doorRectangle,
  hiddenSecretColor,
  SECRET_COLOR,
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

/**
 * The plain walls joined end to end, as a hand draws them: each run of walls meeting two by two at their ends (as the
 * wall tools draw them) one line of points (x0, y0, x1, y1, ...), around its corners; a closed room ends where it
 * starts. A wall's ends are where three or more meet, or none.
 */
export function wallChains(walls: readonly (readonly number[])[]): number[][] {
  const key = (x: number, y: number) => `${x},${y}`;
  const at = new Map<string, number[]>();
  walls.forEach((w, i) => {
    for (const k of [key(w[0], w[1]), key(w[2], w[3])]) {
      at.set(k, [...(at.get(k) ?? []), i]);
    }
  });
  const used = new Set<number>();
  /** Follows the walls from (x, y) along wall {@code first}, through every end where just two meet. */
  const follow = (first: number, x: number, y: number): number[] => {
    const points = [x, y];
    let wall = first;
    for (;;) {
      used.add(wall);
      const w = walls[wall];
      const [nx, ny] = w[0] === x && w[1] === y ? [w[2], w[3]] : [w[0], w[1]];
      points.push(nx, ny);
      [x, y] = [nx, ny];
      const meeting = at.get(key(x, y))!;
      const next = meeting.length === 2 ? meeting.find((i) => !used.has(i)) : undefined;
      if (next === undefined) {
        return points;
      }
      wall = next;
    }
  };
  const chains: number[][] = [];
  // From the loose ends and the crossings first, so a run is drawn from end to end.
  for (const [k, meeting] of at) {
    if (meeting.length !== 2) {
      const [x, y] = k.split(',').map(Number);
      for (const wall of meeting) {
        if (!used.has(wall)) {
          chains.push(follow(wall, x, y));
        }
      }
    }
  }
  // What is left goes round: closed rooms.
  walls.forEach((w, i) => {
    if (!used.has(i)) {
      chains.push(follow(i, w[0], w[1]));
    }
  });
  return chains;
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
function near(points: readonly number[], area: MapRect, margin: number): boolean {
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
  return walls
    .filter(
      (w) => w.kind === 'DOOR' || w.kind === 'WINDOW' || (w.kind === 'SECRET_DOOR' && w.revealed),
    )
    .map((w) =>
      doorRectangle(
        w.x1,
        w.y1,
        w.x2,
        w.y2,
        w.kind === 'WINDOW' ? windowThickness(doorThickness) : doorThickness,
        0,
      ),
    );
}

/**
 * The walls, doors and windows as a hand draws them in pencil, by color, as the board shows them to the viewer (see
 * {@link WallLayer}), only those near {@code area}: plain walls of a color and thickness joined end to end, each run
 * one line around its corners, as wide as the board draws them ({@code widths}); a hidden secret door as dashes as wide
 * as the wall it hides in; a door as a rectangle as long as the opening and as thick as the GM
 * chose, hatched when closed (a revealed secret door outlined in purple, with a purple diamond); a window as a thin
 * rectangle with a pane line when open, slats across when closed. All with a firm hand, the walls' ends as
 * {@code wallCaps} says. With {@code floors} (what is room), the rock outside the thin walls that bound a room is
 * hatched, as on Dyson Logos's maps (see {@link hatching}), in quick strokes.
 */
export function sketchedWalls(
  walls: readonly Wall[],
  doorThickness: number,
  isGm: boolean,
  area: MapRect,
  widths: WallWidths = DEFAULT_WALL_WIDTHS,
  floors: readonly Floor[] = [],
  wallCaps: LineCap = 'round',
): PencilColor[] {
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
  // door, which looks like one) end as {@code wallCaps} says.
  const add = (color: number, width: number, ...lines: readonly (readonly number[])[]) =>
    put(color, width, { firm: true }, lines);
  const addWall = (color: number, width: number, ...lines: readonly (readonly number[])[]) =>
    put(color, width, { firm: true, cap: wallCaps }, lines);

  // The rock outside the thin walls that bound a room, hatched in the color of the wall it lies along: quick strokes.
  for (const { color, strokes } of hatching(walls, floors, area, (w) => wallColor(w, isGm).color)) {
    put(color, HATCH_WIDTH, {}, strokes);
  }

  // The plain walls by color and width: only walls alike are drawn as one run.
  const plain = new Map<string, { color: number; width: number; segments: number[][] }>();
  for (const wall of walls) {
    const { x1, y1, x2, y2 } = wall;
    if (wall.kind === 'WALL') {
      const { color } = wallColor(wall, isGm);
      const width = wallWidth(wall.thickness, widths);
      const key = `${color}/${width}`;
      const run = plain.get(key) ?? { color, width, segments: [] };
      run.segments.push([x1, y1, x2, y2]);
      plain.set(key, run);
    } else if (wall.kind === 'SECRET_DOOR' && !wall.revealed) {
      addWall(
        hiddenSecretColor(wall),
        wallWidth(wall.thickness, widths),
        ...dashes(x1, y1, x2, y2).map(sketchedPath),
      );
    } else if (wall.kind === 'WINDOW') {
      const color = windowColor(wall);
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
      const c = doorRectangle(x1, y1, x2, y2, doorThickness, 0);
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
  for (const { color, width, segments } of plain.values()) {
    addWall(color, width, ...wallChains(segments).map(sketchedPath));
  }
  return [...byColor].map(([color, lines]) => ({ color, lines }));
}
