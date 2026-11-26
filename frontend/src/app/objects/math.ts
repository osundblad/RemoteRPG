/*
 * The small math the generators draw with, pixel by pixel. Each is exactly the arithmetic it replaces in the files
 * that had their own copy: the pictures are pinned (goldens.spec.ts), so a change here changes them.
 */

/** {@code t} kept from 0 to 1. */
export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

/** 0 below {@code edge0}, 1 above {@code edge1}, and a smooth step between (a cubic, flat at both ends). */
export function smoothstep(edge0: number, edge1: number, t: number): number {
  const u = clamp01((t - edge0) / (edge1 - edge0));
  return u * u * (3 - 2 * u);
}

/** The point (or color) {@code t} of the way from {@code a} to {@code b}, each of three numbers. */
export function mix3(
  a: readonly number[],
  b: readonly number[],
  t: number,
): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
