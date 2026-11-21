import type { Walls } from './buildings';
import {
  At,
  carpetFloor,
  closedDoor,
  earthFloor,
  flagFloor,
  hearth,
  plankFloor,
  rubble,
  weeds,
} from './building-parts';
import {
  bounds,
  BuildingDesign,
  Floor,
  GridLine,
  HALVES,
  innerWalls,
  insideCorners,
  OpeningKind,
  outline,
  OutlineRun,
  rooms,
} from './building-design';
import { between, random, Random, wholeBetween } from './noise';
import { ObjectWall, PX_PER_SQUARE, rgba } from './object-generator';
import { mottle, softInk } from './realism';
import { cracks } from './statues';

/** A half square, in picture pixels. */
const HALF_PX = PX_PER_SQUARE / 2;

/** How a designed building looks: its walls' material, its condition, its chimneys and the seed of its details. */
export interface DesignLook {
  walls: Walls;
  condition: string;
  chimneys: number;
  seed: number;
}

/** The size of the designed building's picture, in squares: the box round its footprint. */
export function designSize(design: BuildingDesign): { width: number; height: number } {
  const box = bounds(design)!;
  return { width: (box.right - box.left) / 2, height: (box.bottom - box.top) / 2 };
}

/**
 * A straight stretch of wall: an outer one along the footprint's edge, its thickness reaching into the building, or
 * an inner one, its thickness either side of its line. {@code from} and {@code to} are along it, {@code at} across
 * it, all in half squares.
 */
interface Stretch {
  across: boolean;
  from: number;
  to: number;
  at: number;
  /** The way into the building from an outer wall; 0 for an inner one. */
  inward: number;
  /** Whether each end meets the footprint turning inward (an inside corner), for outer walls. */
  insideCorners: [boolean, boolean];
  /** The doors, windows and openings along it, and, in a ruin, where it has fallen. */
  breaks: { from: number; to: number; kind: OpeningKind | 'FALLEN' }[];
}

function stretchOf(line: GridLine, inward: number, corners: [boolean, boolean]): Stretch {
  const across = line.y1 === line.y2;
  return {
    across,
    from: across ? line.x1 : line.y1,
    to: across ? line.x2 : line.y2,
    at: across ? line.y1 : line.x1,
    inward,
    insideCorners: corners,
    breaks: [],
  };
}

/** Whether the opening lies along the stretch. */
function onStretch(opening: GridLine, stretch: Stretch): boolean {
  const across = opening.y1 === opening.y2;
  if (across !== stretch.across) {
    return false;
  }
  const at = across ? opening.y1 : opening.x1;
  const from = across ? opening.x1 : opening.y1;
  const to = across ? opening.x2 : opening.y2;
  return at === stretch.at && from >= stretch.from && to <= stretch.to;
}

/**
 * The building's walls, outer and inner, with their doors, windows and openings, and in a ruin the stretches that
 * have fallen (from the seed), the same for its picture and its map walls.
 */
function stretches(design: BuildingDesign, look: DesignLook): Stretch[] {
  const outer = outline(design).map((run: OutlineRun) =>
    stretchOf(run.line, run.inward.x + run.inward.y, insideCorners(design, run)),
  );
  const inner = innerWalls(design).map((line) => stretchOf(line, 0, [false, false]));
  const all = [...outer, ...inner];
  for (const opening of design.openings) {
    const stretch = all.find((s) => onStretch(opening, s));
    if (stretch) {
      const across = opening.y1 === opening.y2;
      stretch.breaks.push({
        from: across ? opening.x1 : opening.y1,
        to: across ? opening.x2 : opening.y2,
        kind: opening.kind,
      });
    }
  }
  if (look.condition === 'ruined') {
    const rand = random(look.seed + 211);
    const long = outer.filter((s) => s.to - s.from >= 3);
    for (let i = 0, n = wholeBetween(rand, 1, 3); i < n && long.length > 0; i++) {
      const stretch = long[Math.floor(rand() * long.length)];
      const size = wholeBetween(rand, 1, 2);
      const from = stretch.from + Math.floor(rand() * (stretch.to - stretch.from - size + 1));
      const to = from + size;
      if (!stretch.breaks.some((b) => b.from < to && b.to > from)) {
        stretch.breaks.push({ from, to, kind: 'FALLEN' });
      }
    }
  }
  all.forEach((s) => s.breaks.sort((a, b) => a.from - b.from));
  return all;
}

/** Whether a break leaves the wall open: an opening, a fallen stretch, or a door gone from a ruin. */
function isGap(kind: OpeningKind | 'FALLEN', condition: string): boolean {
  return kind === 'OPENING' || kind === 'FALLEN' || (kind === 'DOOR' && condition === 'ruined');
}

/** The pieces of [from, to] left between the gaps. */
function spans(from: number, to: number, gaps: { from: number; to: number }[]): [number, number][] {
  const pieces: [number, number][] = [];
  let at = from;
  for (const gap of gaps) {
    if (gap.from > at) {
      pieces.push([at, Math.min(gap.from, to)]);
    }
    at = Math.max(at, gap.to);
  }
  if (at < to) {
    pieces.push([at, to]);
  }
  return pieces.filter(([a, b]) => b > a);
}

// ---- the map's walls ----

/**
 * The building's walls as map walls, in squares from the picture's centre: along the middle of each wall drawn (an
 * outer wall's middle lies half its thickness inside the footprint, so the corners are moved to meet), plain walls
 * broken by doors (closed), windows (open), secret doors and gaps. With {@code outerOnly}, only the outer walls,
 * unbroken, for a building seen from outside.
 */
export function designMapWalls(
  design: BuildingDesign,
  look: DesignLook,
  outerOnly = false,
): ObjectWall[] {
  const box = bounds(design)!;
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  // Half the walls' thickness, in half squares.
  const half = look.walls.thickness;
  const outerLines = outline(design).map((r) => r.line);
  const touchesOutline = (x: number, y: number) =>
    outerLines.some((l) => x >= l.x1 && x <= l.x2 && y >= l.y1 && y <= l.y2);
  const result: ObjectWall[] = [];
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  const add = (
    s: Stretch,
    at: number,
    from: number,
    to: number,
    kind: ObjectWall['kind'],
    open: boolean,
  ) => {
    if (to - from < 0.1) {
      return;
    }
    const [x1, y1, x2, y2] = s.across ? [from, at, to, at] : [at, from, at, to];
    result.push({
      x1: round((x1 - cx) / 2),
      y1: round((y1 - cy) / 2),
      x2: round((x2 - cx) / 2),
      y2: round((y2 - cy) / 2),
      kind,
      open,
    });
  };
  for (const found of stretches(design, look)) {
    // Seen from outside, the building is closed all round: its outer walls without their doors and windows.
    if (outerOnly && found.inward === 0) {
      continue;
    }
    const s = outerOnly ? { ...found, breaks: [] } : found;
    let from = s.from;
    let to = s.to;
    let at = s.at;
    if (s.inward !== 0) {
      at += s.inward * half;
      from += s.insideCorners[0] ? -half : half;
      to += s.insideCorners[1] ? half : -half;
    } else {
      const point = (along: number) =>
        (s.across ? [along, s.at] : [s.at, along]) as [number, number];
      if (touchesOutline(...point(s.from))) {
        from += half;
      }
      if (touchesOutline(...point(s.to))) {
        to -= half;
      }
    }
    const breaks = s.breaks.map((b) => ({
      ...b,
      from: Math.max(b.from, from),
      to: Math.min(b.to, to),
    }));
    for (const [a, b] of spans(from, to, breaks)) {
      add(s, at, a, b, 'WALL', false);
    }
    for (const b of breaks) {
      if (isGap(b.kind, look.condition) || b.to <= b.from) {
        continue;
      }
      const kind = b.kind as Exclude<OpeningKind, 'OPENING'>;
      add(s, at, b.from, b.to, kind, kind === 'WINDOW');
    }
  }
  return result;
}

// ---- the picture ----

/**
 * Draws the designed building seen from inside, on a canvas as large as the box round its footprint: each room's
 * floor, a hearth by each chimney, the walls with their doors, windows and openings, and its wear.
 */
export function drawDesignedInside(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: DesignLook,
): void {
  const box = bounds(design)!;
  const rand = random(look.seed);
  const ink = Math.max(1.5, PX_PER_SQUARE * 0.02);
  const px = (h: number, origin: number) => (h - origin) * HALF_PX;
  const t = look.walls.thickness * PX_PER_SQUARE;
  const inner = t * 0.7;
  const all = stretches(design, look);

  floors(ctx, design, look, box, rand, ink);

  // A hearth by each chimney, against the longest outer walls.
  for (const spot of chimneySpots(design, all, look.chimneys)) {
    const along = (spot.stretch.from + spot.stretch.to) / 2;
    const depth = t + PX_PER_SQUARE * 0.15;
    const a = px(along, spot.stretch.across ? box.left : box.top);
    const b =
      px(spot.stretch.at, spot.stretch.across ? box.top : box.left) + spot.stretch.inward * depth;
    hearth(ctx, atOf(spot.stretch), a, b, true, look.condition === 'ruined', ink);
  }

  // The walls: one shape, so they cast one shadow, broken where they are open.
  const pieces: {
    s: Stretch;
    a0: number;
    a1: number;
    b0: number;
    b1: number;
    ends: [boolean, boolean];
  }[] = [];
  for (const s of all) {
    const origin = s.across ? box.left : box.top;
    const e = px(s.at, s.across ? box.top : box.left);
    const [b0, b1] = s.inward !== 0 ? [e, e + s.inward * t] : [e - inner / 2, e + inner / 2];
    const from = px(s.from, origin) - (s.inward !== 0 && s.insideCorners[0] ? t : 0);
    const to = px(s.to, origin) + (s.inward !== 0 && s.insideCorners[1] ? t : 0);
    // Doors stand in a gap of their own; windows are panes in the wall.
    const gaps = s.breaks
      .filter((b) => isGap(b.kind, look.condition) || b.kind === 'DOOR')
      .map((b) => ({ from: px(b.from, origin), to: px(b.to, origin) }));
    for (const [a0, a1] of spans(from, to, gaps)) {
      pieces.push({
        s,
        a0,
        a1,
        b0,
        b1,
        ends: [gaps.some((g) => g.to === a0), gaps.some((g) => g.from === a1)],
      });
    }
  }
  ctx.save();
  ctx.beginPath();
  // Each piece as a rectangle of its own, all wound the same way, so where pieces overlap (at the corners) the
  // non-zero fill keeps the overlap rather than cutting it out.
  for (const p of pieces) {
    const at = atOf(p.s);
    const a = at(p.a0, p.b0);
    const b = at(p.a1, p.b1);
    ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  }
  ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
  ctx.shadowBlur = PX_PER_SQUARE * 0.06;
  ctx.shadowOffsetX = PX_PER_SQUARE * 0.05;
  ctx.shadowOffsetY = PX_PER_SQUARE * 0.07;
  ctx.fillStyle = look.walls.color;
  ctx.fill('nonzero');
  ctx.restore();
  // Their faces, and the ends where they stop at an opening; joints or posts across them.
  ctx.strokeStyle = softInk(look.walls.line, 0.65);
  ctx.lineWidth = ink * 0.6;
  const every = PX_PER_SQUARE * (look.walls.floor === 'flags' ? 0.35 : 0.9);
  for (const p of pieces) {
    const at = atOf(p.s);
    stroke(ctx, at(p.a0, p.b0), at(p.a1, p.b0));
    stroke(ctx, at(p.a0, p.b1), at(p.a1, p.b1));
    if (p.ends[0]) {
      stroke(ctx, at(p.a0, p.b0), at(p.a0, p.b1));
    }
    if (p.ends[1]) {
      stroke(ctx, at(p.a1, p.b0), at(p.a1, p.b1));
    }
  }
  ctx.lineWidth = ink * (look.walls.floor === 'flags' ? 0.5 : 1.2);
  for (const p of pieces) {
    const at = atOf(p.s);
    for (let a = p.a0 + every; a < p.a1 - every * 0.3; a += every) {
      stroke(ctx, at(a, p.b0), at(a, p.b1));
    }
  }

  // Doors, windows and secret doors in their walls.
  for (const s of all) {
    const origin = s.across ? box.left : box.top;
    const e = px(s.at, s.across ? box.top : box.left);
    const [room, out] = s.inward !== 0 ? [e + s.inward * t, e] : [e - inner / 2, e + inner / 2];
    const at = atOf(s);
    for (const b of s.breaks) {
      const a0 = px(b.from, origin);
      const a1 = px(b.to, origin);
      if (b.kind === 'DOOR' && look.condition !== 'ruined') {
        closedDoor(ctx, at, ink, a0, a1, room, out);
      } else if (b.kind === 'WINDOW') {
        const middle = (room + out) / 2;
        const depth = Math.abs(out - room) * 0.25;
        const corners = [
          at(a0, middle - depth),
          at(a1, middle - depth),
          at(a1, middle + depth),
          at(a0, middle + depth),
        ];
        ctx.beginPath();
        corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
        ctx.closePath();
        ctx.fillStyle = look.condition === 'ruined' ? '#2a2724' : '#a8cde0';
        ctx.fill();
        ctx.strokeStyle = look.walls.line;
        ctx.lineWidth = ink * 0.5;
        ctx.stroke();
      } else if (b.kind === 'SECRET_DOOR') {
        // A seam either side, faint: only those who look closely see it.
        ctx.strokeStyle = rgba(look.walls.line, 0.35);
        ctx.lineWidth = ink * 0.4;
        stroke(ctx, at(a0, room), at(a0, out));
        stroke(ctx, at(a1, room), at(a1, out));
      }
    }
  }

  wear(ctx, design, look, box, rand, ink);
}

/**
 * Where the chimneys stand, in picture pixels: by the middle of the longest outer walls, {@code inset} pixels in from
 * the building's edge, as many as there are (see {@link chimneySpots}); the hearths stand by them inside.
 */
export function chimneyPlaces(
  design: BuildingDesign,
  look: DesignLook,
  inset: number,
): { x: number; y: number }[] {
  const box = bounds(design)!;
  return chimneySpots(design, stretches(design, look), look.chimneys).map(({ stretch }) => {
    const along =
      ((stretch.from + stretch.to) / 2 - (stretch.across ? box.left : box.top)) * HALF_PX;
    const across =
      (stretch.at - (stretch.across ? box.top : box.left)) * HALF_PX + stretch.inward * inset;
    return stretch.across ? { x: along, y: across } : { x: across, y: along };
  });
}

/** From a stretch's own coordinates (along, across; picture pixels) to the picture's. */
function atOf(s: Stretch): At {
  return s.across ? (a, b) => ({ x: a, y: b }) : (a, b) => ({ x: b, y: a });
}

function stroke(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number },
): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Where the chimneys stand: at the middle of the longest outer walls, as many as there are, clear of openings. */
function chimneySpots(
  design: BuildingDesign,
  all: Stretch[],
  count: number,
): { stretch: Stretch }[] {
  return all
    .filter((s) => s.inward !== 0 && s.to - s.from >= 2)
    .filter((s) => {
      const middle = (s.from + s.to) / 2;
      return !s.breaks.some((b) => b.from - 1 < middle && b.to + 1 > middle);
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, count)
    .map((stretch) => ({ stretch }));
}

/** Each floor where it is: the squares of each kind of floor, drawn in one go, then the light and dark of wear. */
function floors(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: DesignLook,
  box: { left: number; top: number; right: number; bottom: number },
  rand: Random,
  ink: number,
): void {
  const width = (box.right - box.left) * HALF_PX;
  const height = (box.bottom - box.top) * HALF_PX;
  const kinds = new Map<Floor, number[]>();
  for (let i = 0; i < design.cells.length; i++) {
    const cell = design.cells[i] as Floor | '.';
    if (cell === '.') {
      continue;
    }
    const kind: Floor = cell === 'a' ? (look.walls.floor === 'planks' ? 'p' : 'f') : cell;
    kinds.set(kind, [...(kinds.get(kind) ?? []), i]);
  }
  const clipTo = (cells: number[]) => {
    ctx.beginPath();
    for (const i of cells) {
      const x = ((i % HALVES) - box.left) * HALF_PX;
      const y = (Math.floor(i / HALVES) - box.top) * HALF_PX;
      ctx.rect(x - 0.5, y - 0.5, HALF_PX + 1, HALF_PX + 1);
    }
    ctx.clip();
  };
  for (const kind of ['p', 'f', 'c', 'd'] as const) {
    const cells = kinds.get(kind);
    if (!cells) {
      continue;
    }
    ctx.save();
    clipTo(cells);
    const identity: At = (a, b) => ({ x: a, y: b });
    if (kind === 'p') {
      plankFloor(ctx, identity, 0, 0, width, height, rand, ink);
    } else if (kind === 'f') {
      flagFloor(ctx, identity, 0, 0, width, height, rand, ink);
    } else if (kind === 'c') {
      carpetFloor(ctx, 0, 0, width, height, rand, ink);
    } else {
      earthFloor(ctx, 0, 0, width, height, rand);
    }
    ctx.restore();
  }
  ctx.save();
  clipTo([...kinds.values()].flat());
  mottle(ctx, 0, 0, width, height, look.seed + 29, {
    scale: PX_PER_SQUARE * 0.5,
    light: 30,
    dark: 45,
  });
  ctx.restore();
}

/** Cracks across the rooms of a worn building; in a ruin, rubble and weeds too. */
function wear(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: DesignLook,
  box: { left: number; top: number; right: number; bottom: number },
  rand: Random,
  ink: number,
): void {
  if (look.condition === 'kept') {
    return;
  }
  // Only on the building's floor: the box round a room of an odd shape reaches outside it.
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < design.cells.length; i++) {
    if (design.cells[i] !== '.') {
      ctx.rect(
        ((i % HALVES) - box.left) * HALF_PX - 0.5,
        (Math.floor(i / HALVES) - box.top) * HALF_PX - 0.5,
        HALF_PX + 1,
        HALF_PX + 1,
      );
    }
  }
  ctx.clip();
  wearWithin(ctx, design, look, box, rand, ink);
  ctx.restore();
}

/** The wear itself: cracks across each room, and in a ruin rubble and weeds. */
function wearWithin(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: DesignLook,
  box: { left: number; top: number; right: number; bottom: number },
  rand: Random,
  ink: number,
): void {
  const centre = (i: number) => ({
    x: ((i % HALVES) - box.left + 0.5) * HALF_PX,
    y: (Math.floor(i / HALVES) - box.top + 0.5) * HALF_PX,
  });
  // Cracks across each room of some size, within the box round it.
  for (const room of rooms(design)) {
    if (room.length < 8) {
      continue;
    }
    const xs = room.map((i) => i % HALVES);
    const ys = room.map((i) => Math.floor(i / HALVES));
    const x0 = (Math.min(...xs) - box.left) * HALF_PX;
    const x1 = (Math.max(...xs) + 1 - box.left) * HALF_PX;
    const y0 = (Math.min(...ys) - box.top) * HALF_PX;
    const y1 = (Math.max(...ys) + 1 - box.top) * HALF_PX;
    const radius = Math.min(x1 - x0, y1 - y0) * 0.45;
    cracks(ctx, (x0 + x1) / 2, (y0 + y1) / 2, radius, rgba('#1a1612', 0.6), rand, ink, 3);
  }
  if (look.condition !== 'ruined') {
    return;
  }
  const cells = [...design.cells].flatMap((c, i) => (c === '.' ? [] : [i]));
  for (let i = 0, n = Math.round(cells.length / 4) + 3; i < n; i++) {
    const p = centre(cells[Math.floor(rand() * cells.length)]);
    // Kept as far in from the picture's edge as the largest lump reaches.
    const reach = PX_PER_SQUARE * 0.13;
    const width = (box.right - box.left) * HALF_PX;
    const height = (box.bottom - box.top) * HALF_PX;
    rubble(
      ctx,
      {
        x: Math.max(reach, Math.min(width - reach, p.x + between(rand, -12, 12))),
        y: Math.max(reach, Math.min(height - reach, p.y + between(rand, -12, 12))),
      },
      rand,
      look.walls.color,
      look.walls.line,
      ink,
    );
  }
  for (let i = 0; i < 6; i++) {
    weeds(ctx, centre(cells[Math.floor(rand() * cells.length)]), rand, ink);
  }
}
