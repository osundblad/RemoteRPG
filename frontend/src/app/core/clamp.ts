/** The value kept from {@code min} to {@code max}: {@code min} below it, {@code max} above it. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
