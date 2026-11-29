import { SQUARE } from './materials';

/** The most squares a generated background can have along each side (5600 pixels). */
export const MAX_BACKGROUND_SQUARES = 80;

/** The smallest and the largest the patches can be, times their usual size. */
export const PATCH_SIZES = { least: 0.25, most: 4 };

/** What a generated background's ground is made of, and how big it is. */
export interface BackgroundSettings {
  /** The id of the main material. */
  material: string;
  /** The id of a second material scattered over the main one in patches, or null for none. */
  patch: string | null;
  /** How much of the ground the patches cover, from 0 (none) to 1 (all). */
  patchAmount: number;
  /**
   * How large the patches are, times their usual size (from {@link PATCH_SIZES} least to most): smaller ones are more,
   * covering as much. Missing is 1.
   */
  patchSize?: number;
  widthSquares: number;
  heightSquares: number;
  /** Any 32-bit number; the same settings and seed always give the same picture. */
  seed: number;
  /** Whether fences, walls and hedges cast shadows: unless false. */
  shadows?: boolean;
}

/** The width and height in board pixels of a background. */
export function backgroundSize(settings: BackgroundSettings): { width: number; height: number } {
  return { width: settings.widthSquares * SQUARE, height: settings.heightSquares * SQUARE };
}
