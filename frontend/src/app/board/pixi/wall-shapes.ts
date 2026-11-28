import type { Graphics } from 'pixi.js';
import type { Wall, WallThickness } from '../../core/models';

/** How wide a thin wall is drawn, in map pixels: as every wall was before walls had a thickness. */
export const THIN_WALL_WIDTH = 5;
/** The campaign's widths of medium and thick walls before it sets them, in map pixels. */
export const DEFAULT_WALL_WIDTHS: WallWidths = { medium: 18, thick: 30 };

/** How wide medium and thick walls are drawn, in map pixels, as the campaign sets them. */
export interface WallWidths {
  medium: number;
  thick: number;
}

/** How wide a wall of this thickness is drawn, centred on its line, in map pixels; missing is thin. */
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
 * The color of a plain wall: the one the GM drew it in; one drawn before colors existed is red for the GM and brown
 * for players, the GM's a little see-through.
 */
export function wallColor(wall: Wall, isGm: boolean): { color: number; alpha: number } {
  return wall.color
    ? { color: colorNumber(wall.color), alpha: 1 }
    : { color: isGm ? WALL_COLOR : PLAYER_WALL_COLOR, alpha: isGm ? 0.9 : 1 };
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
 * The four corners of a door drawn as a rectangle: centred on the segment, as thick as {@code thickness}, and trimmed
 * by {@code inset} at each end, on the board {@link DOOR_END_INSET}, where the walls' round ends reach into it (purely
 * cosmetic; vision and exploration still use the full segment). Returned flat as [x0,y0, x1,y1, x2,y2, x3,y3] for
 * {@link Graphics.poly}.
 */
export function doorRectangle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  inset = DOOR_END_INSET,
): number[] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  // Unit vector along the segment; zero-length doors collapse to a point so there is nothing to trim.
  const ux = length === 0 ? 0 : (x2 - x1) / length;
  const uy = length === 0 ? 0 : (y2 - y1) / length;
  // Pull each end in by the inset, but never past the midpoint of a very short door.
  const trim = Math.min(inset, length / 2);
  const ax = x1 + ux * trim;
  const ay = y1 + uy * trim;
  const bx = x2 - ux * trim;
  const by = y2 - uy * trim;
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
 * the given door rectangle and a small purple diamond at its centre. Both are in {@link SECRET_COLOR}, independent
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
 * A window as on a floor plan: a thin rectangle along the wall. Open, it is pale glass with a pane line down the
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
  const c = doorRectangle(x1, y1, x2, y2, thickness);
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

/** A {@code #rrggbb} color as a number. */
export function colorNumber(color: string): number {
  return parseInt(color.slice(1), 16);
}
