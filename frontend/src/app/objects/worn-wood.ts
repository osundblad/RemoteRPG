import { shade } from './object-generator';

/** Wood (and stone and gilding) gets darker and grimier with wear, never paler. */

/** How much darker the most worn wood is, and how much its grime darkens it besides, all over and in patches. */
const DARKER = 0.3;
const GRIME = 0.1;
const GRIME_PATCHES = 0.3;
/** How much the patches come to over a whole piece, as a share of the darkest. */
export const PATCHED = 0.25;

/** How much darker wood bared by the most worn paint is than other worn wood. */
export const BARED = 0.45;

/** The color as it shows on a piece with the grime of {@code wear} (0 to 1) drawn over it. */
export function wornColor(color: string, wear: number): string {
  return shade(color, -DARKER * wear);
}

/** How much of its light a place keeps under its grime: {@code patch} is how dirty that place is (0 to 1). */
export function grimeAt(wear: number, patch: number): number {
  return 1 - wear * (GRIME + GRIME_PATCHES * patch);
}

/** The color of a piece drawn plain, without grime of its own: as dark as the grime comes to on others. */
export function wornPlain(color: string, wear: number): string {
  return shade(wornColor(color, wear), grimeAt(wear, PATCHED) - 1);
}
