import {
  DEFAULT_DISTANCES,
  Diagonals,
  Distances,
  MAX_SQUARE_SIZE,
  MAX_UNIT_LENGTH,
  SquareScale,
} from './models/distances';
import { isRecord, shown, unknownKeys } from './plain-values';

/** The words a settings file writes for how diagonal steps count. */
const DIAGONAL_WORDS: Record<string, Diagonals> = {
  'each counts 1': 'EACH_COUNTS_ONE',
  alternate: 'ALTERNATE',
  'true distance': 'TRUE_DISTANCE',
};
const DISTANCES_KEYS = ['square', 'diagonals'];

/**
 * Why a square cannot be saved as it is, or null: it must be longer than nothing and at most 100000, with a unit of at
 * most 12 characters, as the server allows.
 */
export function squareProblem(scale: SquareScale): string | null {
  if (!Number.isFinite(scale.size) || scale.size <= 0 || scale.size > MAX_SQUARE_SIZE) {
    return `A square must be longer than 0 and at most ${MAX_SQUARE_SIZE}.`;
  }
  if (scale.unit.trim().length > MAX_UNIT_LENGTH) {
    return `A unit may be at most ${MAX_UNIT_LENGTH} characters.`;
  }
  return null;
}

/** A square as a file writes it: "1.5 m", or just the number without a unit. */
export function squareWord(scale: SquareScale): string | number {
  const unit = scale.unit.trim();
  return unit ? `${scale.size} ${unit}` : scale.size;
}

/**
 * A square as a file gives it: "1.5 m", "5 ft", "1,5 m", or a bare number (no unit: squares only); null for anything
 * else, or a square the server would refuse.
 */
export function readSquare(value: unknown): SquareScale | null {
  let scale: SquareScale | null = null;
  if (typeof value === 'number') {
    scale = { size: value, unit: '' };
  } else if (typeof value === 'string') {
    const match = /^\s*(\d+(?:[.,]\d+)?)\s*(.*?)\s*$/.exec(value);
    scale = match ? { size: Number(match[1].replace(',', '.')), unit: match[2] } : null;
  }
  return scale && !squareProblem(scale) ? scale : null;
}

/** Whether two campaigns count distances alike. */
export function sameDistances(a: Distances, b: Distances): boolean {
  return (
    a.square.size === b.square.size &&
    a.square.unit.trim() === b.square.unit.trim() &&
    a.diagonals === b.diagonals
  );
}

/** The distances as a file writes them, or null when they are the defaults (squares of 1.5 m, each diagonal 1). */
export function distancesEntry(distances: Distances): Record<string, string | number> | null {
  if (sameDistances(distances, DEFAULT_DISTANCES)) {
    return null;
  }
  const word = Object.keys(DIAGONAL_WORDS).find((w) => DIAGONAL_WORDS[w] === distances.diagonals);
  return { square: squareWord(distances.square), diagonals: word ?? 'each counts 1' };
}

/**
 * The file's distances: missing, the defaults; what is left out, or cannot be used, the default's (and said among what
 * was left out).
 */
export function readDistances(value: unknown, ignored: string[]): Distances {
  if (value === undefined || value === null) {
    return DEFAULT_DISTANCES;
  }
  if (!isRecord(value)) {
    ignored.push(`distances ${shown(value)}`);
    return DEFAULT_DISTANCES;
  }
  ignored.push(...unknownKeys(value, DISTANCES_KEYS).map((k) => `distances ${k}`));
  let square = DEFAULT_DISTANCES.square;
  if (value['square'] !== undefined) {
    const read = readSquare(value['square']);
    if (read) {
      square = read;
    } else {
      ignored.push(`distances square ${shown(value['square'])}`);
    }
  }
  let diagonals = DEFAULT_DISTANCES.diagonals;
  const word = value['diagonals'];
  if (word !== undefined) {
    const read = typeof word === 'string' ? DIAGONAL_WORDS[word.trim().toLowerCase()] : undefined;
    if (read) {
      diagonals = read;
    } else {
      ignored.push(`distances diagonals ${shown(word)}`);
    }
  }
  return { square, diagonals };
}
