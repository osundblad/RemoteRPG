import { between, random } from './noise';

/**
 * Folds in cloth: the line a carpet is turned back along, a corner turned over as a foot catches it, and for any
 * point, which side of a fold it lies and where it lands when turned over.
 */

/**
 * A cloth turned back along a line through (x, y), in its picture's pixels: the cloth on the side the {@code angle}
 * points to lies turned over onto the other side, its underside up (the color {@code underside}, plain; or the cloth's
 * own a little darker, its pattern showing through), rounded along the fold and casting a shadow by its edge. A
 * {@code hidden} one is turned under another cloth's flap: only cut along the line.
 */
export interface Fold {
  x: number;
  y: number;
  angle: number;
  underside?: string;
  hidden?: boolean;
}

/**
 * A corner of a carpet turned over, as a foot catches it: a rectangular one's corner (which, by the seed) folded along a
 * line across it at about 45° (give or take 15°), a third to three fifths of the shorter side in from the corner; a round
 * one's edge folded along a chord, as much of it. Kept within the picture ({@link foldWithin}).
 */
export function cornerFold(round: boolean, width: number, height: number, seed: number): Fold {
  const rand = random(seed ^ 0x2545f491);
  const short = Math.min(width, height);
  const reach = between(rand, 0.35, 0.6) * short;
  const tilt = between(rand, -0.26, 0.26);
  if (round) {
    // Towards any point of the edge, a chord as far in from it as a corner's fold would be.
    const straight = rand() * Math.PI * 2;
    const r = short / 2;
    const fold = {
      x: width / 2 + Math.cos(straight) * (r - reach * 0.6),
      y: height / 2 + Math.sin(straight) * (r - reach * 0.6),
      angle: straight,
    };
    return foldWithin(fold, width, height);
  }
  return foldCorner(Math.floor(rand() * 4), reach, tilt, width, height);
}

/**
 * A corner of a picture {@code width} × {@code height} turned over (0 its top left, 1 top right, 2 bottom left, 3 bottom
 * right): along a line across it, at 45° turned by {@code tilt}, cutting the sides about {@code reach} in from the
 * corner; kept within the picture ({@link foldWithin}).
 */
export function foldCorner(
  corner: number,
  reach: number,
  tilt: number,
  width: number,
  height: number,
): Fold {
  const cx = corner % 2 ? width : 0;
  const cy = corner >= 2 ? height : 0;
  // Out towards the corner, along its diagonal; the line as far in from the corner as it cuts the sides at.
  const straight = Math.atan2(cy ? 1 : -1, cx ? 1 : -1);
  const fold = {
    x: cx - Math.cos(straight) * reach * Math.SQRT1_2,
    y: cy - Math.sin(straight) * reach * Math.SQRT1_2,
    angle: straight + tilt,
  };
  return foldWithin(fold, width, height, straight);
}

/** How far past a fold's line a point lies, towards the part turned over (negative on the other side). */
export function pastFold(fold: Fold, x: number, y: number): number {
  return (x - fold.x) * Math.cos(fold.angle) + (y - fold.y) * Math.sin(fold.angle);
}

/** A point turned over a fold's line: as far on its other side. */
export function turnedOver(fold: Fold, x: number, y: number): { x: number; y: number } {
  const s = pastFold(fold, x, y);
  return { x: x - 2 * s * Math.cos(fold.angle), y: y - 2 * s * Math.sin(fold.angle) };
}

/**
 * The fold, made to keep what it turns over within a picture {@code width} × {@code height}: turned less towards the
 * {@code straight} way where its corners, turned over, would reach past the picture's edge, and then turning less of the
 * cloth over (its line moved towards the part turned) until they do not.
 */
export function foldWithin(fold: Fold, width: number, height: number, straight = fold.angle): Fold {
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ];
  const fits = (f: Fold) =>
    corners.every(([x, y]) => {
      if (pastFold(f, x, y) <= 0) {
        return true;
      }
      const p = turnedOver(f, x, y);
      return p.x >= -0.5 && p.y >= -0.5 && p.x <= width + 0.5 && p.y <= height + 0.5;
    });
  let f = fold;
  for (let i = 0; i < 8 && !fits(f); i++) {
    f = { ...f, angle: straight + (f.angle - straight) / 2 };
  }
  if (fits(f)) {
    return f;
  }
  // As much turned over as fits: the line moved towards the part turned, found by halving the way between turning it
  // all (too much) and nothing (which fits).
  const deepest = Math.max(...corners.map(([x, y]) => pastFold(f, x, y)));
  const moved = (by: number) => ({
    ...f,
    x: f.x + Math.cos(f.angle) * by,
    y: f.y + Math.sin(f.angle) * by,
  });
  let low = 0;
  let high = deepest;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (fits(moved(mid))) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return moved(high);
}

/** The fold with less of the cloth turned over: its line moved towards the part turned, by {@code by} pixels. */
export function foldBack(fold: Fold, by: number): Fold {
  return {
    ...fold,
    x: fold.x + Math.cos(fold.angle) * by,
    y: fold.y + Math.sin(fold.angle) * by,
  };
}
