/**
 * The shapes a flight of stairs takes, seen from above, as plain geometry in squares (x to the right, y down): its
 * steps, each an outline, in order from where it starts, and the line walked along it, which its arrows follow. Drawn
 * by the Stairs generator (stairs.ts); every shape but the straight one turns right or left: a turn to the left is the
 * mirror image of one to the right, a spiral to the left is walked round the other way.
 */

/** A point, in squares from the top left corner of the object. */
export interface Pt {
  x: number;
  y: number;
}

/** The shapes, in the order they are offered. */
export type StairShape = 'straight' | 'quarter' | 'lTurn' | 'spiral';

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
  /** The edge it is entered by, and the one it is left by, which its walls leave open. */
  entry: [Pt, Pt];
  exit: [Pt, Pt];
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
  /**
   * Where a spiral is open, without steps: from {@code openFrom} clockwise to {@code openTo}, in degrees clockwise from
   * straight up (90 is to the right, 180 down); its steps go round the rest. Both the same: none, a whole turn.
   */
  openFrom: number;
  openTo: number;
}

/** Whether the shape is the spiral, which goes round a pillar and may go up and down at once. */
export const isSpiral = (shape: StairShape): boolean => shape === 'spiral';

/** How many degrees a spiral's steps go round: from the end of its opening clockwise to its start; all, without one. */
export function spiralTurn(openFrom: number, openTo: number): number {
  const turn = (((openFrom - openTo) % 360) + 360) % 360;
  return turn === 0 ? 360 : turn;
}

/**
 * Where a flight of {@code count} steps going up and down parts: entered at both ends, the steps before this one go up
 * from its start and those from it on go down from its end, the highest of the one over the lowest of the other.
 */
export function upDownSplit(count: number): number {
  return Math.round(count / 2);
}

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
      : shape === 'spiral'
        ? spiral(sizes.diameter, sizes.pillar, sizes.openFrom, sizes.openTo, hand)
        : straight(sizes.width, sizes.length);
  return hand === 'left' && (shape === 'quarter' || shape === 'lTurn') ? mirrored(plan) : plan;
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
    entry: [
      { x: 0, y: length },
      { x: width, y: length },
    ],
    exit: [
      { x: 0, y: 0 },
      { x: width, y: 0 },
    ],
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
    entry:
      below.length > 0
        ? [
            { x: 0, y: length },
            { x: width, y: length },
          ]
        : [pivot, hits[0].at],
    exit:
      second > 0
        ? [
            { x: width + second, y: 0 },
            { x: width + second, y: width },
          ]
        : [hits[fans].at, pivot],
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
 * A spiral round a pillar {@code pillar} in radius (none at 0), its steps going round from the end of its opening
 * ({@code openTo}) clockwise to its start ({@code openFrom}); turning right it is walked that way, turning left the
 * other way, from {@code openFrom} back round to {@code openTo}.
 */
function spiral(
  diameter: number,
  pillar: number,
  openFrom: number,
  openTo: number,
  hand: Hand,
): StairPlan {
  const radius = diameter / 2;
  const middle = { x: radius, y: radius };
  const post = Math.max(0, Math.min(pillar, radius * WIDEST_PILLAR));
  const turn = (spiralTurn(openFrom, openTo) * Math.PI) / 180;
  const count = Math.max(3, Math.round((spiralSteps(diameter) * turn) / (Math.PI * 2)));
  const step = turn / count;
  // Angles on the map, y down, from pointing right: growing angles go clockwise, and straight up is -90 degrees.
  const first = ((openTo - 90) * Math.PI) / 180;
  const at = (angle: number, r: number): Pt => ({
    x: middle.x + Math.cos(angle) * r,
    y: middle.y + Math.sin(angle) * r,
  });
  // The outer edge as short straight pieces, a few to a step, so it looks round.
  const pieces = Math.max(2, Math.ceil(step / (Math.PI / 24)));
  const right = hand === 'right';
  const clockwise = Array.from({ length: count }, (_, k) => {
    const from = first + k * step;
    const to = from + step;
    const outer = Array.from({ length: pieces + 1 }, (_, p) =>
      at(to - ((to - from) * p) / pieces, radius),
    );
    return { from, to, outline: [at(from, post), at(to, post), ...outer] };
  });
  // Walked clockwise, a step's front is the edge at its start; the other way, the one at its end.
  const ordered = right ? clockwise : [...clockwise].reverse();
  const treads: Tread[] = ordered.map((t, k) => {
    const edge = right ? t.from : t.to;
    return { outline: t.outline, front: k === 0 ? null : [at(edge, post), at(edge, radius)] };
  });
  const walked = (post + radius) / 2;
  const last = first + turn;
  const samples = Math.max(8, Math.ceil(turn / (Math.PI / 36)));
  const path = Array.from({ length: samples + 1 }, (_, p) =>
    at(first + (turn * p) / samples, walked),
  );
  const start: [Pt, Pt] = [at(first, post), at(first, radius)];
  const end: [Pt, Pt] = [at(last, post), at(last, radius)];
  return {
    width: diameter,
    height: diameter,
    flight: radius - post,
    treads,
    path: right ? path : path.reverse(),
    post: post > 0 ? { x: middle.x, y: middle.y, r: post } : null,
    entry: right ? start : end,
    exit: right ? end : start,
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
    entry: [flip(plan.entry[0]), flip(plan.entry[1])],
    exit: [flip(plan.exit[0]), flip(plan.exit[1])],
  };
}

/**
 * The walls round a flight, in squares: every edge of its steps that no other step shares, but those it is entered
 * and left by, pieces in a line joined; and a spiral's pillar all the way round, past its opening too.
 */
export function planWalls(plan: StairPlan): [Pt, Pt][] {
  const key = (p: Pt) => `${p.x.toFixed(5)},${p.y.toFixed(5)}`;
  const edgeKey = (a: Pt, b: Pt) => [key(a), key(b)].sort().join(' ');
  const count = new Map<string, number>();
  const edges: [Pt, Pt][] = [];
  for (const tread of plan.treads) {
    tread.outline.forEach((a, i) => {
      const b = tread.outline[(i + 1) % tread.outline.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) {
        return;
      }
      const k = edgeKey(a, b);
      count.set(k, (count.get(k) ?? 0) + 1);
      edges.push([a, b]);
    });
  }
  const open = new Set([edgeKey(...plan.entry), edgeKey(...plan.exit)]);
  const post = plan.post;
  const onPost = (p: Pt) =>
    post !== null && Math.abs(Math.hypot(p.x - post.x, p.y - post.y) - post.r) < 1e-6;
  const outer = edges.filter(([a, b]) => {
    const k = edgeKey(a, b);
    // The steps' edges along the pillar give way to the pillar's own wall.
    return count.get(k) === 1 && !open.has(k) && !(onPost(a) && onPost(b));
  });
  return [...joined(outer), ...(post ? circle(post, PILLAR_PIECES) : [])];
}

/** How many straight pieces a pillar's wall is made of, all the way round. */
export const PILLAR_PIECES = 24;

/** A circle as {@code pieces} straight walls. */
function circle(middle: { x: number; y: number; r: number }, pieces: number): [Pt, Pt][] {
  const at = (k: number): Pt => ({
    x: middle.x + Math.cos((k * Math.PI * 2) / pieces) * middle.r,
    y: middle.y + Math.sin((k * Math.PI * 2) / pieces) * middle.r,
  });
  return Array.from({ length: pieces }, (_, k) => [at(k), at(k + 1)]);
}

/** The pieces, those that meet end to end in a straight line joined into one. */
function joined(pieces: [Pt, Pt][]): [Pt, Pt][] {
  const out = pieces.map(([a, b]) => [a, b] as [Pt, Pt]);
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6;
  const inLine = (a: Pt, b: Pt, c: Pt) =>
    Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-6;
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        const [a, b] = out[i];
        const [c, d] = out[j];
        // The point they share, and their far ends.
        const ends: [Pt, Pt, Pt] | null = near(b, c)
          ? [a, b, d]
          : near(b, d)
            ? [a, b, c]
            : near(a, c)
              ? [b, a, d]
              : near(a, d)
                ? [b, a, c]
                : null;
        if (ends && inLine(ends[0], ends[1], ends[2])) {
          out[i] = [ends[0], ends[2]];
          out.splice(j, 1);
          merged = true;
        }
      }
    }
  }
  return out;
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
