/**
 * The shapes a flight of stairs takes, seen from above, as plain geometry in squares (x to the right, y down): its
 * steps, each an outline, in order from where it starts, and the line walked along it, which its arrows follow. Drawn
 * by the Stairs generator (stairs.ts); every shape but the straight one turns right or left, left the mirror image.
 */

/** A point, in squares from the top left corner of the object. */
export interface Pt {
  x: number;
  y: number;
}

/** The shapes, in the order they are offered. */
export type StairShape = 'straight' | 'quarter' | 'lTurn' | 'spiral' | 'spiralThreeQuarter';

/** Which way a turning flight turns, walked from where it starts. */
export type Hand = 'right' | 'left';

/** One step: its outline, and the edge it shares with the step before it (none for the first). */
export interface Tread {
  outline: Pt[];
  front: [Pt, Pt] | null;
}

/** A flight of stairs laid out: its size, its steps from where it starts, and the line walked along it. */
export interface StairPlan {
  /** Its size, in squares. */
  width: number;
  height: number;
  /** How wide the flight is, across the way it is walked, in squares (a spiral's: from its post to its edge). */
  flight: number;
  treads: Tread[];
  /** The line walked along the flight, down its middle, from where it starts to where it ends. */
  path: Pt[];
  /** A spiral's pillar, in its middle; none without one. */
  post: { x: number; y: number; r: number } | null;
}

/** The sizes a plan is made from, in squares; each shape uses those it has. */
export interface StairSizes {
  /** How wide the flight is. */
  width: number;
  /** How long the flight is, up to the far side of its turn. */
  length: number;
  /** How long an L-turn's second flight is, after the turn. */
  second: number;
  /** How far a spiral is across. */
  diameter: number;
  /** The radius of the pillar a spiral turns round: none at 0, at most {@link WIDEST_PILLAR} of the spiral's. */
  pillar: number;
}

/** Whether the shape is one of the spirals, which go round a post and may go up and down at once. */
export const isSpiral = (shape: StairShape): boolean =>
  shape === 'spiral' || shape === 'spiralThreeQuarter';

/** How many steps a straight run this many squares long has: three a square, never fewer than two. */
export function straightSteps(length: number): number {
  return Math.max(2, Math.round(length * 3));
}

/** How many steps a quarter turn this many squares wide has: four on a flight a square wide, never fewer than three. */
export function turnSteps(width: number): number {
  return Math.max(3, Math.round(width * 4));
}

/** How many steps a whole turn of a spiral this many squares across has: 16 on one 2 squares across, at least 12. */
export function spiralSteps(diameter: number): number {
  return Math.max(12, 4 * Math.round(diameter * 2));
}

/** The widest a spiral's pillar may be, as a share of the spiral's radius, leaving its steps room. */
export const WIDEST_PILLAR = 0.8;

/** The plan of a flight of the shape, turning {@code hand}, of these sizes. */
export function stairPlan(shape: StairShape, hand: Hand, sizes: StairSizes): StairPlan {
  const plan =
    shape === 'quarter' || shape === 'lTurn'
      ? turning(
          sizes.width,
          Math.max(sizes.length, sizes.width),
          shape === 'lTurn' ? sizes.second : 0,
        )
      : shape === 'spiral' || shape === 'spiralThreeQuarter'
        ? spiral(sizes.diameter, sizes.pillar, shape === 'spiral')
        : straight(sizes.width, sizes.length);
  return hand === 'left' && shape !== 'straight' ? mirrored(plan) : plan;
}

/** A straight flight, running up the picture. */
function straight(width: number, length: number): StairPlan {
  return {
    width,
    height: length,
    flight: width,
    treads: run(0, length, width, length, straightSteps(length)),
    path: [
      { x: width / 2, y: length },
      { x: width / 2, y: 0 },
    ],
    post: null,
  };
}

/**
 * The steps of a straight run up the picture, from {@code bottom} to {@code top} (y), {@code left} to
 * {@code left + width} across; the first has no front edge.
 */
function run(left: number, bottom: number, width: number, length: number, steps: number): Tread[] {
  const depth = length / steps;
  return Array.from({ length: steps }, (_, i) => {
    const low = bottom - i * depth;
    const high = low - depth;
    return {
      outline: [
        { x: left, y: low },
        { x: left + width, y: low },
        { x: left + width, y: high },
        { x: left, y: high },
      ],
      front:
        i === 0
          ? null
          : [
              { x: left, y: low },
              { x: left + width, y: low },
            ],
    };
  });
}

/**
 * A flight that runs up the picture and turns right at the top, its steps fanning round the inner corner of the turn
 * (a square as wide as the flight, at the top left), and with a second flight to the right after it; with none, it
 * leaves through the right side of the turn (a quarter turn). An L-turn's outer corner is cut off, as a wall would be.
 */
function turning(width: number, length: number, second: number): StairPlan {
  const pivot = { x: width, y: width };
  const cut = second > 0 ? width / 2 : 0;
  // The turn's outer edge, from the bottom left of the turn round to its top right.
  const edge: Pt[] =
    cut > 0
      ? [
          { x: 0, y: width },
          { x: 0, y: cut },
          { x: cut, y: 0 },
          { x: width, y: 0 },
        ]
      : [
          { x: 0, y: width },
          { x: 0, y: 0 },
          { x: width, y: 0 },
        ];
  const fans = turnSteps(width);
  // Where each line between the turn's steps meets its outer edge: at even angles, from pointing left to pointing up.
  const hits = Array.from({ length: fans + 1 }, (_, k) => {
    const angle = ((Math.PI / 2) * k) / fans;
    return edgeHit(edge, pivot, { x: -Math.cos(angle), y: -Math.sin(angle) });
  });
  const straightPart = length - width;
  const below =
    straightPart > 0 ? run(0, length, width, straightPart, straightSteps(straightPart)) : [];
  const turn: Tread[] = hits.slice(0, -1).map((hit, k) => {
    const next = hits[k + 1];
    const corners = edge.filter((_, i) => {
      const s = edgeLength(edge, i);
      return s > hit.s + 1e-9 && s < next.s - 1e-9;
    });
    return {
      outline: [pivot, hit.at, ...corners, next.at],
      front: below.length > 0 || k > 0 ? [pivot, hit.at] : null,
    };
  });
  const after: Tread[] = [];
  if (second > 0) {
    const steps = straightSteps(second);
    const depth = second / steps;
    for (let j = 0; j < steps; j++) {
      const from = width + j * depth;
      after.push({
        outline: [
          { x: from, y: width },
          { x: from, y: 0 },
          { x: from + depth, y: 0 },
          { x: from + depth, y: width },
        ],
        front: [
          { x: from, y: width },
          { x: from, y: 0 },
        ],
      });
    }
  }
  const middle = width / 2;
  const path: Pt[] = [{ x: middle, y: length }];
  // Round the turn's inner corner, half the flight's width out.
  for (let k = 0; k <= 12; k++) {
    const angle = Math.PI + ((Math.PI / 2) * k) / 12;
    path.push({ x: pivot.x + Math.cos(angle) * middle, y: pivot.y + Math.sin(angle) * middle });
  }
  if (second > 0) {
    path.push({ x: width + second, y: middle });
  }
  return {
    width: width + second,
    height: length,
    flight: width,
    treads: [...below, ...turn, ...after],
    path,
    post: null,
  };
}

/** How far along the outline's edges its corner {@code i} is. */
function edgeLength(edge: Pt[], i: number): number {
  let s = 0;
  for (let j = 1; j <= i; j++) {
    s += Math.hypot(edge[j].x - edge[j - 1].x, edge[j].y - edge[j - 1].y);
  }
  return s;
}

/** Where a ray from {@code from} meets the edge, and how far along the edge that is. */
function edgeHit(edge: Pt[], from: Pt, direction: Pt): { at: Pt; s: number } {
  let s = 0;
  let best: { at: Pt; s: number; t: number } | null = null;
  for (let i = 1; i < edge.length; i++) {
    const a = edge[i - 1];
    const b = edge[i];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = direction.x * ey - direction.y * ex;
    const segment = Math.hypot(ex, ey);
    if (Math.abs(denominator) > 1e-12) {
      // from + t * direction = a + u * (b - a)
      const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / denominator;
      const u = ((a.x - from.x) * direction.y - (a.y - from.y) * direction.x) / denominator;
      if (t >= -1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best.t)) {
        best = { at: { x: a.x + u * ex, y: a.y + u * ey }, s: s + u * segment, t };
      }
    }
    s += segment;
  }
  return best ?? { at: edge[edge.length - 1], s };
}

/**
 * A spiral round a pillar {@code pillar} in radius (none at 0), turning right (clockwise on the map): a whole turn,
 * with one step left out at the bottom where it is entered, or three quarters, from the left round the top to the
 * bottom.
 */
function spiral(diameter: number, pillar: number, whole: boolean): StairPlan {
  const radius = diameter / 2;
  const middle = { x: radius, y: radius };
  const post = Math.max(0, Math.min(pillar, radius * WIDEST_PILLAR));
  const all = spiralSteps(diameter);
  const step = (Math.PI * 2) / all;
  const count = whole ? all - 1 : (all * 3) / 4;
  // Angles on the map, y down: growing angles go clockwise. Straight down is a quarter turn.
  const first = whole ? Math.PI / 2 + step / 2 : Math.PI;
  const at = (angle: number, r: number): Pt => ({
    x: middle.x + Math.cos(angle) * r,
    y: middle.y + Math.sin(angle) * r,
  });
  // The outer edge as short straight pieces, a few to a step, so it looks round.
  const pieces = Math.max(2, Math.ceil(step / (Math.PI / 24)));
  const treads: Tread[] = Array.from({ length: count }, (_, k) => {
    const from = first + k * step;
    const to = from + step;
    const outer = Array.from({ length: pieces + 1 }, (_, p) =>
      at(to - ((to - from) * p) / pieces, radius),
    );
    return {
      outline: [at(from, post), at(to, post), ...outer],
      front: k === 0 ? null : [at(from, post), at(from, radius)],
    };
  });
  const walked = (post + radius) / 2;
  const last = first + count * step;
  const samples = Math.max(8, Math.ceil((last - first) / (Math.PI / 36)));
  const path = Array.from({ length: samples + 1 }, (_, p) =>
    at(first + ((last - first) * p) / samples, walked),
  );
  return {
    width: diameter,
    height: diameter,
    flight: radius - post,
    treads,
    path,
    post: post > 0 ? { x: middle.x, y: middle.y, r: post } : null,
  };
}

/** The plan seen in a mirror: turning left rather than right. */
function mirrored(plan: StairPlan): StairPlan {
  const flip = (p: Pt): Pt => ({ x: plan.width - p.x, y: p.y });
  return {
    ...plan,
    treads: plan.treads.map((t) => ({
      outline: t.outline.map(flip),
      front: t.front ? [flip(t.front[0]), flip(t.front[1])] : null,
    })),
    path: plan.path.map(flip),
    post: plan.post ? { ...plan.post, x: plan.width - plan.post.x } : null,
  };
}

/** Whether the point is inside the outline (even-odd). */
export function inside(outline: Pt[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      hit = !hit;
    }
  }
  return hit;
}

/** How long a line through the points is. */
export function pathLength(path: Pt[]): number {
  let s = 0;
  for (let i = 1; i < path.length; i++) {
    s += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }
  return s;
}

/** The point {@code s} along the line, and which way it runs there. */
export function along(path: Pt[], s: number): { at: Pt; direction: Pt } {
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const segment = Math.hypot(b.x - a.x, b.y - a.y);
    if (segment > 0 && (walked + segment >= s || i === path.length - 1)) {
      const u = Math.max(0, Math.min(1, (s - walked) / segment));
      return {
        at: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u },
        direction: { x: (b.x - a.x) / segment, y: (b.y - a.y) / segment },
      };
    }
    walked += segment;
  }
  return { at: path[0], direction: { x: 0, y: -1 } };
}

/** The part of the line from {@code from} to {@code to} along it; walked backwards when {@code to} is less. */
export function subPath(path: Pt[], from: number, to: number): Pt[] {
  const [low, high] = from <= to ? [from, to] : [to, from];
  const part: Pt[] = [along(path, low).at];
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    walked += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (walked > low + 1e-9 && walked < high - 1e-9) {
      part.push(path[i]);
    }
  }
  part.push(along(path, high).at);
  return from <= to ? part : part.reverse();
}
