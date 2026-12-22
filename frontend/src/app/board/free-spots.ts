import type { Point } from '../core/point';

/** A point on the board, in board pixels. */
export type Spot = Point;

/** How far out from the center the search goes, in steps, before it gives up and stacks what is left. */
const MAX_RINGS = 30;

/**
 * Where to put {@code count} new tokens around {@code center}: the free places a {@code step} apart, nearest first
 * (the center, then the ring around it, its own row first, and so on), leaving out any closer than half a step to a
 * token already there or to one placed before it. So new tokens do not land on top of each other.
 */
export function freeSpots(
  center: Spot,
  count: number,
  occupied: readonly Spot[],
  step: number,
): Spot[] {
  const taken = [...occupied];
  const spots: Spot[] = [];
  const free = (p: Spot) => taken.every((t) => Math.hypot(t.x - p.x, t.y - p.y) >= step / 2);
  for (let ring = 0; ring <= MAX_RINGS && spots.length < count; ring++) {
    for (const [dx, dy] of ringSteps(ring)) {
      const p = { x: center.x + dx * step, y: center.y + dy * step };
      if (free(p)) {
        spots.push(p);
        taken.push(p);
        if (spots.length === count) {
          break;
        }
      }
    }
  }
  while (spots.length < count) {
    spots.push({ ...center }); // a board full to the edges of the search: stack the rest
  }
  return spots;
}

/**
 * The steps of a square ring around the center, in the order to fill them: the center's row first (right, then left),
 * then the rows below and then above, nearest first, as a token's name sits under it and would be hidden by a token
 * right below.
 */
function ringSteps(ring: number): [number, number][] {
  if (ring === 0) {
    return [[0, 0]];
  }
  const steps: [number, number][] = [];
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) {
        steps.push([dx, dy]);
      }
    }
  }
  // Its own row first, then below before above, then nearer before farther, right before left.
  const key = ([dx, dy]: [number, number]) => [
    Math.abs(dy),
    dy < 0 ? 1 : 0,
    Math.abs(dx),
    dx < 0 ? 1 : 0,
  ];
  return steps.sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    const i = ka.findIndex((v, n) => v !== kb[n]);
    return i < 0 ? 0 : ka[i] - kb[i];
  });
}
