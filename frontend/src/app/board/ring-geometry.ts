/** A point at {@code radius} and {@code degrees} clockwise from the top, from the centre of a ring menu. */
export function polar(radius: number, degrees: number): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  return { x: Math.sin(radians) * radius, y: -Math.cos(radians) * radius };
}

/**
 * The SVG path of an annular sector between the radii {@code inner} and {@code outer}, from {@code from} to {@code to}
 * degrees clockwise from the top, in a box whose centre is {@code half} pixels from its top left: a slice of a ring
 * menu (the states', the difficulties').
 */
export function ringSector(
  from: number,
  to: number,
  inner: number,
  outer: number,
  half: number,
): string {
  const sweep = Math.min(to - from, 359.99);
  const end = from + sweep;
  const large = sweep > 180 ? 1 : 0;
  const a = polar(outer, from);
  const b = polar(outer, end);
  const c = polar(inner, end);
  const d = polar(inner, from);
  const f = (n: number) => (n + half).toFixed(2);
  return (
    `M${f(a.x)} ${f(a.y)}A${outer} ${outer} 0 ${large} 1 ${f(b.x)} ${f(b.y)}` +
    `L${f(c.x)} ${f(c.y)}A${inner} ${inner} 0 ${large} 0 ${f(d.x)} ${f(d.y)}Z`
  );
}
