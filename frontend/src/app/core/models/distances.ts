/**
 * How long one board square is in the game, as the ruler and the distance a token moved show it: "1.5 m", "5 ft". A
 * blank unit counts squares only.
 */
export interface SquareScale {
  /** How long a square is, in {@link unit}; more than 0, at most 100000. */
  size: number;
  /** The unit, free text of at most 12 characters (ft, m, yd, mi, km...); blank: squares only. */
  unit: string;
}

/**
 * How a diagonal step counts: each as one square (most grids), alternately one and two (1, 2, 1...: D&D 3.5 and
 * Pathfinder), or as far as it really is (√2 a step).
 */
export type Diagonals = 'EACH_COUNTS_ONE' | 'ALTERNATE' | 'TRUE_DISTANCE';

/**
 * How wide a cone template is, its angle at the tip: 15°, 30°, 45°, as wide as it is long (D&D 5e, about 53°), 60°, or a
 * quarter circle (D&D 3.5).
 */
export type Cones =
  'DEGREES_15' | 'DEGREES_30' | 'DEGREES_45' | 'DEGREES_53' | 'DEGREES_60' | 'DEGREES_90';

/** Each cone's angle in degrees, narrowest first. */
export const CONE_ANGLES: Readonly<Record<Cones, number>> = {
  DEGREES_15: 15,
  DEGREES_30: 30,
  DEGREES_45: 45,
  DEGREES_53: 53,
  DEGREES_60: 60,
  DEGREES_90: 90,
};

/**
 * How a campaign counts distances: the length of a square, unless a map has its own, how diagonals count, and how wide
 * its cone templates are.
 */
export interface Distances {
  square: SquareScale;
  diagonals: Diagonals;
  cones: Cones;
}

/** A square of 1.5 m: the campaign's when nothing else is set (as the server's default). */
export const DEFAULT_SQUARE: SquareScale = { size: 1.5, unit: 'm' };

/** The campaign's distances when nothing is set: squares of 1.5 m, each diagonal counting one, 53° cones. */
export const DEFAULT_DISTANCES: Distances = {
  square: DEFAULT_SQUARE,
  diagonals: 'EACH_COUNTS_ONE',
  cones: 'DEGREES_53',
};

/** A cone's angle in degrees. */
export function coneDegrees(cones: Cones): number {
  return CONE_ANGLES[cones];
}

/** The units offered for a square, in the order shown; any other short word may be typed. */
export const SQUARE_UNITS: readonly string[] = ['ft', 'm', 'yd', 'mi', 'km'];

/** The longest a square may be, and the most characters of a unit, as the server allows them. */
export const MAX_SQUARE_SIZE = 100_000;
export const MAX_UNIT_LENGTH = 12;
