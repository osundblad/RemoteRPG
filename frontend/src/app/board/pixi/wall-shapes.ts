import type { Graphics } from 'pixi.js';
import type { Wall, WallCap, WallThickness } from '../../core/models';
import { isOpening } from '../../core/walls';
import { Segment, wallAroundOpenings } from '../geometry';

/** How wide a thin wall is drawn, in map pixels: as every wall was before walls had a thickness. */
export const THIN_WALL_WIDTH = 5;
/** The campaign's widths of medium and thick walls before it sets them, in map pixels. */
export const DEFAULT_WALL_WIDTHS: WallWidths = { medium: 18, thick: 30 };

/** How wide medium and thick walls are drawn, in map pixels, as the campaign sets them. */
export interface WallWidths {
  medium: number;
  thick: number;
}

/** How wide a wall of this thickness is drawn, centered on its line, in map pixels; missing is thin. */
export function wallWidth(thickness: WallThickness | undefined, widths: WallWidths): number {
  return thickness === 'MEDIUM'
    ? widths.medium
    : thickness === 'THICK'
      ? widths.thick
      : THIN_WALL_WIDTH;
}

const WALL_COLOR = 0xff4d4d;
/** Players see the plain walls as brown lines (the GM keeps the red ones). */
const PLAYER_WALL_COLOR = 0x8b5a2b;
const DOOR_COLOR = 0xffa500;
const OPEN_DOOR_COLOR = 0x7ee081;
/** Windows drawn before colors existed: steel blue. */
const WINDOW_COLOR = 0x5b8db8;

/**
 * The color of a plain wall: the one the GM drew it in, as see-through as that is (not at all to not drawn: a wall a
 * building's picture already shows); one drawn before colors existed is red for the GM and brown for players, the GM's
 * a little see-through.
 */
export function wallColor(wall: Wall, isGm: boolean): { color: number; alpha: number } {
  return wall.color
    ? { color: colorNumber(wall.color), alpha: colorAlpha(wall.color) }
    : { color: isGm ? WALL_COLOR : PLAYER_WALL_COLOR, alpha: isGm ? 0.9 : 1 };
}

/** Whether the wall is drawn in a color the GM made wholly see-through: it blocks the view, but is not drawn. */
export function isUndrawn(wall: Wall): boolean {
  return wall.color !== null && colorAlpha(wall.color) === 0;
}

/** The color of a door (or a revealed secret door): its own, or, drawn before colors existed, orange or green open. */
export function doorColor(wall: Wall): number {
  return wall.color ? colorNumber(wall.color) : wall.doorOpen ? OPEN_DOOR_COLOR : DOOR_COLOR;
}

/** The color of a hidden secret door's dashes: its own, or purple. */
export function hiddenSecretColor(wall: Wall): number {
  return wall.color ? colorNumber(wall.color) : SECRET_COLOR;
}

/** The color of a window: its own, or, drawn before colors existed, steel blue. */
export function windowColor(wall: Wall): number {
  return wall.color ? colorNumber(wall.color) : WINDOW_COLOR;
}

/** The purple of a secret door: its dashed line while hidden, and its mark once revealed. */
export const SECRET_COLOR = 0xd36bff;
const DASH = 12;
const GAP = 9;
/** Cosmetic gap, in world pixels, left at each end of a drawn door so it clearly does not touch the walls. */
const DOOR_END_INSET = 6;
/** The pale blue of the glass seen in an open window. */
const WINDOW_GLASS = 0x9fd8ff;
/** Distance, in world pixels, between the slats drawn across a closed window's shutters. */
const WINDOW_SLAT_SPACING = 8;

/** Adds a dashed line to the path of {@code g}; the caller strokes it. */
export function dashedLine(g: Graphics, x1: number, y1: number, x2: number, y2: number): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) {
    return;
  }
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  for (let at = 0; at < length; at += DASH + GAP) {
    const end = Math.min(at + DASH, length);
    g.moveTo(x1 + ux * at, y1 + uy * at).lineTo(x1 + ux * end, y1 + uy * end);
  }
}

/**
 * The four corners of a door drawn as a rectangle: centered on the segment, as thick as {@code thickness}, and trimmed
 * at each end by {@code inset} (one for both ends, or the first end's and the second's), {@link DOOR_END_INSET} unless
 * said, so it sits in the wall's opening apart from the walls (purely cosmetic; vision and exploration still use the
 * full segment). Returned flat as [x0,y0, x1,y1, x2,y2, x3,y3] for {@link Graphics.poly}.
 */
export function doorRectangle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  inset: number | readonly [number, number] = DOOR_END_INSET,
): number[] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  // Unit vector along the segment; zero-length doors collapse to a point so there is nothing to trim.
  const ux = length === 0 ? 0 : (x2 - x1) / length;
  const uy = length === 0 ? 0 : (y2 - y1) / length;
  // Pull each end in by its inset, but never past the midpoint of a very short door.
  const [first, second] = typeof inset === 'number' ? [inset, inset] : inset;
  const from = Math.min(first, length / 2);
  const to = Math.min(second, length / 2);
  const ax = x1 + ux * from;
  const ay = y1 + uy * from;
  const bx = x2 - ux * to;
  const by = y2 - uy * to;
  // Perpendicular unit vector, scaled to half the thickness.
  const hx = -uy * (thickness / 2);
  const hy = ux * (thickness / 2);
  return [ax + hx, ay + hy, bx + hx, by + hy, bx - hx, by - hy, ax - hx, ay - hy];
}

/** Adds the four edges of a rectangle (flat corners) as dashed lines to the path of {@code g}; caller strokes. */
function dashedRectangle(g: Graphics, c: number[]): void {
  dashedLine(g, c[0], c[1], c[2], c[3]);
  dashedLine(g, c[2], c[3], c[4], c[5]);
  dashedLine(g, c[4], c[5], c[6], c[7]);
  dashedLine(g, c[6], c[7], c[0], c[1]);
}

/**
 * Marks a (revealed) secret door so it stands apart from an ordinary door: a thick purple dashed outline around
 * the given door rectangle and a small purple diamond at its center. Both are in {@link SECRET_COLOR}, independent
 * of the door's open/closed fill, so the "secret" cue reads at any zoom. Caller has already filled the body.
 */
export function secretDoorMark(g: Graphics, corners: number[], thickness: number): void {
  dashedRectangle(g, corners);
  g.stroke({ width: 3, color: SECRET_COLOR, alpha: 1 });
  const cx = (corners[0] + corners[2] + corners[4] + corners[6]) / 4;
  const cy = (corners[1] + corners[3] + corners[5] + corners[7]) / 4;
  const r = Math.max(5, thickness * 0.45);
  g.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]).fill({ color: SECRET_COLOR, alpha: 1 });
}

/** A window is drawn half as thick as a door, so it reads as part of the wall rather than a slab. */
export function windowThickness(doorThickness: number): number {
  return Math.max(4, doorThickness / 2);
}

/**
 * How wide a wall, door or window is drawn across its line, in board pixels: one drawn as a plain wall as thick as it
 * is (see {@link wallWidth}), a window as {@link windowThickness} has it, and a door as thick as the map's doors.
 */
export function wallDrawnWidth(wall: Wall, widths: WallWidths, doorThickness: number): number {
  if (!isOpening(wall)) {
    return wallWidth(wall.thickness, widths);
  }
  return wall.kind === 'WINDOW' ? windowThickness(doorThickness) : doorThickness;
}

/** A darker shade of a light color or a lighter shade of a dark one, so lines on top of it always show. */
export function contrastTone(color: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 140;
  const shade = (c: number) => Math.round(light ? c * 0.45 : c + (255 - c) * 0.55);
  return (shade(r) << 16) | (shade(g) << 8) | shade(b);
}

/**
 * A window as on a floor plan: a thin rectangle along the wall, the whole length of its opening, so it touches the
 * walls on either side (unlike a door, which sits apart from them). Open, it is pale glass with a pane line down the
 * middle; closed, it is filled in its color with slats across, for the shutters or curtains. {@code alpha} fades the
 * whole mark, for the preview.
 */
export function windowMark(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  color: number,
  open: boolean,
  alpha = 1,
): void {
  const c = doorRectangle(x1, y1, x2, y2, thickness, 0);
  if (open) {
    g.poly(c).fill({ color: WINDOW_GLASS, alpha: 0.35 * alpha });
    g.moveTo((c[0] + c[6]) / 2, (c[1] + c[7]) / 2)
      .lineTo((c[2] + c[4]) / 2, (c[3] + c[5]) / 2)
      .stroke({ width: 1.5, color, alpha: alpha });
  } else {
    g.poly(c).fill({ color, alpha: 0.95 * alpha });
    const length = Math.hypot(c[2] - c[0], c[3] - c[1]);
    const slats = Math.max(2, Math.round(length / WINDOW_SLAT_SPACING));
    for (let i = 1; i < slats; i++) {
      const t = i / slats;
      g.moveTo(c[0] + (c[2] - c[0]) * t, c[1] + (c[3] - c[1]) * t).lineTo(
        c[6] + (c[4] - c[6]) * t,
        c[7] + (c[5] - c[7]) * t,
      );
    }
    g.stroke({ width: 1.5, color: contrastTone(color), alpha: alpha });
  }
  g.poly(c).stroke({ width: 2, color, alpha: 0.95 * alpha });
}

/** How far apart a wall's end and a door's may be and still meet, in map pixels (as the server cuts walls). */
const MEETS = 2;

/**
 * The plain walls about to be drawn, as they will be: each cut around the doors, windows and secret doors already among
 * {@code walls} that lie along it (see {@link wallAroundOpenings}), so those stay open. A wall nothing lies along is
 * given back as it is.
 */
export function newWallPieces(segments: readonly Segment[], walls: readonly Wall[]): Segment[] {
  const openings = walls.filter((w) => w.kind !== 'WALL');
  return segments.flatMap((s) => wallAroundOpenings(s, openings));
}

/** How far from the line of a door or window a wall may turn and still run on into it: about 10 degrees. */
const IN_LINE = Math.sin((10 * Math.PI) / 180);

/**
 * Whether a wall end at (x, y), reached from (fromX, fromY), runs on into a door or window ending there (within
 * {@link MEETS}), in line with it: the opening is in that wall, so the wall is cut flat for it, whatever its ends (see
 * {@link strokeWallRun}). A wall meeting a door's end at an angle, at a corner, keeps its own end.
 */
export type OpeningEnds = (x: number, y: number, fromX: number, fromY: number) => boolean;

/** Where the doors, windows and revealed secret doors among {@code walls} end, and which way they run (see {@link OpeningEnds}). */
export function openingEnds(walls: readonly Wall[]): OpeningEnds {
  const ends = walls.filter(isOpening).flatMap((w) => {
    const length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (length === 0) {
      return [];
    }
    const [ux, uy] = [(w.x2 - w.x1) / length, (w.y2 - w.y1) / length];
    return [
      [w.x1, w.y1, ux, uy],
      [w.x2, w.y2, ux, uy],
    ];
  });
  return (x, y, fromX, fromY) => {
    const length = Math.hypot(x - fromX, y - fromY);
    if (length === 0) {
      return false;
    }
    const [dx, dy] = [(x - fromX) / length, (y - fromY) / length];
    return ends.some(
      ([ex, ey, ux, uy]) =>
        Math.hypot(ex - x, ey - y) <= MEETS && Math.abs(dx * uy - dy * ux) < IN_LINE,
    );
  };
}

/** How a run of walls is stroked: its width, color and opacity. */
export interface WallRunStyle {
  width: number;
  color: number | string;
  alpha: number;
}

/**
 * Strokes a run of walls (x0, y0, x1, y1, ...; see {@link wallChains}) on {@code g}: its free ends as {@code cap} says
 * (see {@link wallStrokeEnds}), but flat where {@code flatAt} says (where it runs on into a door or window, the wall
 * is cut clean for it); a closed room has no ends. Pixi gives a stroke one end for both, so a run flat at one end only is stroked
 * flat, and its other end drawn on: half its width further for a square end, a half circle beyond it for a round one.
 */
export function strokeWallRun(
  g: Graphics,
  points: readonly number[],
  style: WallRunStyle,
  cap: WallCap | undefined,
  flatAt: OpeningEnds,
): void {
  const n = points.length;
  const closed = n >= 8 && points[0] === points[n - 2] && points[1] === points[n - 1];
  const flatStart = !closed && flatAt(points[0], points[1], points[2], points[3]);
  const flatEnd = !closed && flatAt(points[n - 2], points[n - 1], points[n - 4], points[n - 3]);
  const ends = wallStrokeEnds(cap);
  if (ends.cap === 'butt' || (!flatStart && !flatEnd)) {
    wallPath(g, points);
    g.stroke({ ...style, ...ends });
    return;
  }
  /** The unit vector out of the run at (x, y), its end, from (fromX, fromY), the point before. */
  const out = (x: number, y: number, fromX: number, fromY: number) => {
    const length = Math.hypot(x - fromX, y - fromY) || 1;
    return [(x - fromX) / length, (y - fromY) / length];
  };
  const [sx, sy] = out(points[0], points[1], points[2], points[3]);
  const [ex, ey] = out(points[n - 2], points[n - 1], points[n - 4], points[n - 3]);
  const half = style.width / 2;
  if (ends.cap === 'square') {
    const drawn = [...points];
    if (!flatStart) {
      drawn[0] += sx * half;
      drawn[1] += sy * half;
    }
    if (!flatEnd) {
      drawn[n - 2] += ex * half;
      drawn[n - 1] += ey * half;
    }
    wallPath(g, drawn);
    g.stroke({ ...style, cap: 'butt', join: 'miter' });
    return;
  }
  wallPath(g, points);
  g.stroke({ ...style, cap: 'butt', join: 'round' });
  const freeEnds: [boolean, number, number, number, number][] = [
    [!flatStart, points[0], points[1], sx, sy],
    [!flatEnd, points[n - 2], points[n - 1], ex, ey],
  ];
  for (const [free, x, y, ux, uy] of freeEnds) {
    if (free) {
      const angle = Math.atan2(uy, ux);
      g.arc(x, y, half, angle - Math.PI / 2, angle + Math.PI / 2)
        .closePath()
        .fill({ color: style.color, alpha: style.alpha });
    }
  }
}

/**
 * How a stroke of walls with these ends is drawn in Pixi: its free ends as the cap says (round when not said), its
 * corners round with round ends and sharp (mitred) with flat ones, as the corners of a room built of such walls.
 */
export function wallStrokeEnds(cap: WallCap | undefined): {
  cap: 'butt' | 'round' | 'square';
  join: 'round' | 'miter';
} {
  return cap === 'BUTT'
    ? { cap: 'butt', join: 'miter' }
    : cap === 'SQUARE'
      ? { cap: 'square', join: 'miter' }
      : { cap: 'round', join: 'round' };
}

/**
 * Walls (x1, y1, x2, y2 each) joined end to end: each run of walls meeting two by two at their ends (as the wall tools
 * draw them) one line of points (x0, y0, x1, y1, ...), around its corners; a closed room ends where it starts. A run
 * ends where three or more walls meet, or none.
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

/**
 * Adds a run of walls (x0, y0, x1, y1, ...) to the path of {@code g} as one line, closed when it ends where it starts
 * (so its corner there is joined like the others); the caller strokes it.
 */
export function wallPath(g: Graphics, points: readonly number[]): void {
  const n = points.length;
  const closed = n >= 8 && points[0] === points[n - 2] && points[1] === points[n - 1];
  g.moveTo(points[0], points[1]);
  for (let k = 2; k < (closed ? n - 2 : n); k += 2) {
    g.lineTo(points[k], points[k + 1]);
  }
  if (closed) {
    g.closePath();
  }
}

/** A {@code #rrggbb} color as a number; of a see-through {@code #rrggbbaa} one, its color without the alpha. */
export function colorNumber(color: string): number {
  return parseInt(color.slice(1, 7), 16);
}

/** How opaque a {@code #rrggbb} or {@code #rrggbbaa} color is, 0 (wholly see-through) to 1. */
export function colorAlpha(color: string): number {
  return color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
}
