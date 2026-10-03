/** Distance from point (px, py) to the segment (ax, ay)-(bx, by). */
export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Distance from a point to a polyline given as a flat list x0, y0, x1, y1, ... */
export function distanceToPolyline(px: number, py: number, points: readonly number[]): number {
  if (points.length < 2) {
    return Infinity;
  }
  if (points.length === 2) {
    return Math.hypot(px - points[0], py - points[1]);
  }
  let best = Infinity;
  for (let i = 0; i + 3 < points.length; i += 2) {
    best = Math.min(
      best,
      distanceToSegment(px, py, points[i], points[i + 1], points[i + 2], points[i + 3]),
    );
  }
  return best;
}

/** Parses "#rrggbb" or "#rrggbbaa" into a numeric colour and an alpha in 0..1. */
export function parseColor(hex: string): { color: number; alpha: number } {
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(hex);
  if (!match) {
    return { color: 0xffffff, alpha: 1 };
  }
  return {
    color: parseInt(match[1], 16),
    alpha: match[2] ? parseInt(match[2], 16) / 255 : 1,
  };
}

/** Two letters to show inside a token. */
export function initials(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return (words[0][0] + words[1][0]).toUpperCase();
}
