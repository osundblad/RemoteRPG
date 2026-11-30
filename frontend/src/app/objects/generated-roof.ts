import { between, perlin, random, unitHash, wholeBetween } from './noise';
import { PX_PER_SQUARE, rgba, shade } from './object-generator';
import { mottle, scratch, softInk } from './realism';
import { cloud, Point, shore, traceLobed, tracePolygon } from './shapes';
import { box, House, HouseShape } from './generated-house';
import { bush, bushClumps } from './trees-classic';
import { TREE_SCHEMES } from './tree-schemes';

/**
 * The generated house's roof (buildings.ts): gable, hipped, pyramid hip or shed, in courses of thatch, shingles, slate
 * or tiles, or of logs (under grass on a sod roof), with patches of snow, and on a ruin the holes it has fallen in at,
 * with the beams and rafters showing through and their edges ragged.
 */

/**
 * The holes in a fallen-in roof, in the house's coordinates (u along the ridge, v across it): one or more, more on a
 * bigger roof, each of its own size and ragged, none overlapping another, all within the eaves.
 */
export function roofHoles(length: number, breadth: number, eave: number, seed: number): Point[][] {
  const rand = random(seed);
  const squares = (length * breadth) / PX_PER_SQUARE ** 2;
  const count = wholeBetween(rand, 1, Math.min(4, 1 + Math.floor(squares / 6)));
  const placed: { x: number; y: number; r: number }[] = [];
  const holes: Point[][] = [];
  for (let tries = 0; holes.length < count && tries < count * 12; tries++) {
    const rx = Math.max(PX_PER_SQUARE * 0.35, length * between(rand, 0.06, 0.2));
    const ry = Math.max(PX_PER_SQUARE * 0.3, breadth * between(rand, 0.1, 0.28));
    const cx = between(rand, eave + rx * 0.7, length - eave - rx * 0.7);
    const cy = between(rand, eave + ry * 0.7, breadth - eave - ry * 0.7);
    const r = Math.max(rx, ry) * 1.15;
    if (placed.some((q) => Math.hypot(q.x - cx, q.y - cy) < q.r + r)) {
      continue;
    }
    placed.push({ x: cx, y: cy, r });
    // A ragged edge: the shore's wobble, and a random nick or tooth at every point.
    holes.push(
      shore(cx, cy, rx, ry, seed + 7 + holes.length * 31, rand, 1).map((p) => {
        const out = Math.hypot(p.x - cx, p.y - cy) || 1;
        const nick = (rand() - 0.5) * PX_PER_SQUARE * 0.07;
        return {
          x: Math.min(length - eave, Math.max(eave, p.x + ((p.x - cx) / out) * nick)),
          y: Math.min(breadth - eave, Math.max(eave, p.y + ((p.y - cy) / out) * nick)),
        };
      }),
    );
  }
  return holes;
}

/** A log's width on a roof of logs, and under the grass of a sod roof, in squares. */
export const LOG_WIDTH = 0.2;
/** The logs of a sod roof, under its grass: their color and ink. */
export const LOG_WOOD = { color: '#7d5b3b', ink: '#2e1e10' };
/** Where a sod roof's grass is thin enough for the logs to show through: its noise below this. */
export const BARE_TURF = -0.36;

/**
 * One slope of the roof, in the house's coordinates (u along the ridge, v across it). It is drawn in a strip, s along
 * its eave and t up from it (u and v, or v and u on the end of a hipped or pyramid roof), cut to its outline.
 */
interface Slope {
  /** The slope's outline, when it is not the whole strip. */
  outline?: Point[];
  /** Whether s runs along v and t along u: an end of the roof, its eave across the ridge's line. */
  end: boolean;
  s0: number;
  s1: number;
  t0: number;
  t1: number;
  /** Whether its eave is at t0 rather than t1. */
  eaveFirst: boolean;
  /** How much lighter (or darker) it is, facing the light from the top left (or away from it). */
  light: number;
  /** How far up from the eave the slope reaches at s, to the ridge or a hip. */
  span: (s: number) => number;
}

/**
 * The slopes of a roof of the house's shape between its eaves: a gable roof's two meeting at the ridge, a hipped
 * roof's two with an end sloping down from each end of the ridge, a pyramid's four meeting over the middle, a shed's
 * one sloping down to the back.
 */
function slopesOf(house: HouseShape, u0: number, u1: number, eave: number): Slope[] {
  const v1 = house.breadth - eave;
  const ridge = house.breadth / 2;
  const full = (t0: number, t1: number) => () => t1 - t0;
  const side = (
    t0: number,
    t1: number,
    light: number,
    span: (s: number) => number,
    outline?: Point[],
  ): Slope => ({ outline, end: false, s0: u0, s1: u1, t0, t1, eaveFirst: light > 0, light, span });
  const end = (
    t0: number,
    t1: number,
    light: number,
    span: (s: number) => number,
    outline: Point[],
  ): Slope => ({ outline, end: true, s0: eave, s1: v1, t0, t1, eaveFirst: light > 0, light, span });
  const p = (u: number, v: number): Point => ({ x: u, y: v });
  if (house.roofShape === 'shed') {
    return [side(eave, v1, 0.12, full(eave, v1))];
  }
  if (house.roofShape === 'hipped' || house.roofShape === 'pyramid') {
    // The ridge's ends: as far in from the ends as it is from the eaves, or both over the middle.
    const reach = house.roofShape === 'pyramid' ? (u1 - u0) / 2 : ridge - eave;
    const a = u0 + reach;
    const b = u1 - reach;
    // How far up each slope reaches: to the ridge, or less near a hip (the pyramid's slopes as steep as they are).
    const sides = (s: number) =>
      Math.max(0, Math.min(s - u0, u1 - s, reach) * ((ridge - eave) / reach));
    const ends = (s: number) =>
      Math.max(0, Math.min(s - eave, v1 - s, ridge - eave) * (reach / (ridge - eave)));
    return [
      side(eave, ridge, 0.12, sides, [p(u0, eave), p(u1, eave), p(b, ridge), p(a, ridge)]),
      side(ridge, v1, -0.12, sides, [p(a, ridge), p(b, ridge), p(u1, v1), p(u0, v1)]),
      end(u0, a, 0.06, ends, [p(u0, eave), p(a, ridge), p(u0, v1)]),
      end(b, u1, -0.06, ends, [p(u1, eave), p(u1, v1), p(b, ridge)]),
    ];
  }
  return [side(eave, ridge, 0.12, full(eave, ridge)), side(ridge, v1, -0.12, full(ridge, v1))];
}

/** Whether the roof is of logs, bare or under grass. */
const ofLogs = (house: HouseShape) => house.roofKind === 'logs' || house.roofKind === 'sod';

/**
 * The logs of a slope, side by side along its eave, each a little wider or narrower: the same each time for the
 * house's seed, so the gaps of a ruin (see {@link logGaps}) are where whole logs were.
 */
function logLayout(house: HouseShape, slope: Slope, index: number): [number, number][] {
  const rand = random(house.seed + 307 + index * 13);
  const logs: [number, number][] = [];
  for (let s = slope.s0; s < slope.s1;) {
    const b = Math.min(slope.s1, s + PX_PER_SQUARE * LOG_WIDTH * between(rand, 0.85, 1.15));
    logs.push([s, b]);
    s = b;
  }
  return logs;
}

/** A piece of log fallen from a ruined roof of logs: where it was, and how long it is. */
export interface LogGap {
  /** The gap it left in the roof, in the picture: its broken ends jagged. */
  outline: Point[];
  /** The middle of the gap, in the picture. */
  x: number;
  y: number;
  length: number;
}

/**
 * Where a ruined roof of logs (bare or under grass) has lost pieces of its logs, fallen into the house: one to three,
 * more on a bigger roof, each a whole log's width and up to two squares long, never two side by side.
 */
export function logGaps(house: HouseShape): LogGap[] {
  if (house.condition !== 'ruined' || !ofLogs(house)) {
    return [];
  }
  const { length, breadth, margin } = house;
  const eave = margin * 0.6;
  const slopes = slopesOf(house, eave, length - eave, eave);
  const rand = random(house.seed + 131);
  const count = wholeBetween(
    rand,
    1,
    Math.min(3, 1 + Math.floor((length * breadth) / PX_PER_SQUARE ** 2 / 8)),
  );
  const taken: { slope: number; s: number }[] = [];
  const gaps: LogGap[] = [];
  for (let tries = 0; gaps.length < count && tries < count * 12; tries++) {
    const index = Math.floor(rand() * slopes.length);
    const slope = slopes[index];
    const layout = logLayout(house, slope, index);
    const [a, b] = layout[Math.floor(between(rand, 0.2, 0.8) * layout.length)];
    const span = Math.min(slope.span(a), slope.span(b));
    if (
      span < PX_PER_SQUARE * 0.8 ||
      taken.some((t) => t.slope === index && Math.abs(t.s - a) < PX_PER_SQUARE * 0.6)
    ) {
      continue;
    }
    taken.push({ slope: index, s: a });
    const piece = between(rand, PX_PER_SQUARE * 0.7, Math.min(PX_PER_SQUARE * 2, span));
    const from = between(rand, 0, span - piece);
    // From s along the log and d up from the eave to the picture.
    const view = along(house, slope);
    const at = (s: number, d: number) => view.at(s, slope.eaveFirst ? slope.t0 + d : slope.t1 - d);
    // Each broken end a zigzag across the log; straight where the piece reaches the eave or the ridge.
    const tooth = PX_PER_SQUARE * 0.08;
    const end = (d: number, outward: number) =>
      [0, 1, 2, 3, 4].map((k) =>
        at(a + ((b - a) * k) / 4, Math.min(span, Math.max(0, d + (k % 2 ? tooth * outward : 0)))),
      );
    const outline = [...end(from, -1), ...end(from + piece, 1).reverse()];
    const middle = at((a + b) / 2, from + piece / 2);
    gaps.push({ outline, x: middle.x, y: middle.y, length: piece });
  }
  return gaps;
}

/**
 * The pieces of log fallen from a ruined roof (see {@link logGaps}), on the floor beneath the gaps they left: each at a
 * random angle, some broken in two, their ends splintered, and on a sod roof a clod of turf fallen with them. A piece
 * that would reach past the floor ({@code floor} false at an end) is drawn shorter, or not at all.
 */
export function fallenLogs(
  ctx: CanvasRenderingContext2D,
  gaps: readonly { x: number; y: number; length: number }[],
  seed: number,
  sod: boolean,
  floor: (p: Point) => boolean,
): void {
  const rand = random(seed + 151);
  const ink = Math.max(1.5, PX_PER_SQUARE * 0.02);
  const width = PX_PER_SQUARE * LOG_WIDTH;
  for (const gap of gaps) {
    const share = rand() < 0.6 ? between(rand, 0.35, 0.65) : 1;
    const pieces = share < 1 ? [gap.length * share, gap.length * (1 - share)] : [gap.length];
    if (sod) {
      // The clod of turf, beneath the logs.
      const r = PX_PER_SQUARE * between(rand, 0.18, 0.28);
      const shape = cloud(
        gap.x + between(rand, -0.3, 0.3) * PX_PER_SQUARE,
        gap.y + between(rand, -0.3, 0.3) * PX_PER_SQUARE,
        r,
        wholeBetween(rand, 6, 9),
        0.8,
        rand,
      );
      traceLobed(ctx, shape);
      ctx.fillStyle = '#5a4630';
      ctx.fill();
      ctx.save();
      ctx.translate(-r * 0.12, -r * 0.12);
      traceLobed(ctx, shape);
      ctx.fillStyle = '#5f7d33';
      ctx.fill();
      ctx.restore();
    }
    for (const piece of pieces) {
      const angle = rand() * Math.PI;
      const c = {
        x: gap.x + between(rand, -0.45, 0.45) * PX_PER_SQUARE,
        y: gap.y + between(rand, -0.45, 0.45) * PX_PER_SQUARE,
      };
      const thickness = width * between(rand, 0.85, 1.1);
      // Shortened until both ends, splinters and shadow included, lie on the floor.
      const splinters = thickness * 1.7 + ink * 3;
      for (let k = 1; k > 0.3; k -= 0.15) {
        const half = (piece * k) / 2;
        const along = (d: number) => ({
          x: c.x + Math.cos(angle) * d,
          y: c.y + Math.sin(angle) * d,
        });
        const a = along(-half);
        const b = along(half);
        if (floor(along(-half - splinters)) && floor(along(half + splinters)) && floor(c)) {
          beam({ ctx, rand, ink }, a, b, thickness, { splinterA: true, splinterB: true }, LOG_WOOD);
          break;
        }
      }
    }
  }
}

/** Small bushes rooted in a sod roof's turf, at (x, y) in the picture, {@code r} across; bare and white under snow. */
export function roofBush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  seed: number,
  snow: boolean,
): void {
  const rand = random(seed);
  ctx.save();
  ctx.translate(x - r, y - r);
  bush(
    { ctx, c: r, r, scheme: TREE_SCHEMES[snow ? 'winter' : 'summer'], seed, rand },
    bushClumps(r, r, rand),
  );
  ctx.restore();
}

/** The house as seen along a slope's strip: its {@code at} from (s, t) rather than (u, v). */
function along<H extends HouseShape>(house: H, slope: Slope): H {
  return slope.end ? { ...house, at: (s, t) => house.at(t, s) } : house;
}

/**
 * The generated house's roof, lit from the top left, in courses of thatch, shingles, slate or tiles, or of logs (under
 * grass on a sod roof): gable (two slopes meeting at the ridge), hipped (the ends sloping too), pyramid hip (four
 * slopes meeting over the middle) or shed (one slope, down to the back).
 */
export function roof(house: House, snow: boolean): void {
  const { ctx, length, breadth, margin, roof: r, ink, seed } = house;
  const eave = margin * 0.6;
  const u0 = eave;
  const u1 = length - eave;
  const ridge = breadth / 2;
  // A roof of logs loses pieces of logs rather than falling in.
  const logs = ofLogs(house);
  const holes =
    house.condition !== 'ruined'
      ? []
      : logs
        ? logGaps(house).map((gap) => gap.outline)
        : roofHoles(length, breadth, eave, seed + 101).map((hole) =>
            hole.map((p) => house.at(p.x, p.y)),
          );
  ctx.save();
  // The slopes are drawn within the eaves, and, when the roof has fallen in, around the holes.
  ctx.beginPath();
  [
    house.at(u0, eave),
    house.at(u1, eave),
    house.at(u1, breadth - eave),
    house.at(u0, breadth - eave),
  ].forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  for (const hole of holes) {
    hole.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }
  ctx.clip('evenodd');
  const sod = house.roofKind === 'sod';
  const slopes = slopesOf(house, u0, u1, eave);
  for (const [index, slope] of slopes.entries()) {
    if (slope.outline) {
      ctx.save();
      tracePolygon(
        ctx,
        slope.outline.map((p) => house.at(p.x, p.y)),
      );
      ctx.clip();
    }
    const view = along(house, slope);
    box(view, slope.s0, slope.t0, slope.s1, slope.t1);
    ctx.fillStyle = shade(sod ? LOG_WOOD.color : r.color, slope.light);
    ctx.fill();
    if (logs) {
      logsOf(view, logLayout(house, slope, index), slope.t0, slope.t1, slope.light);
    } else {
      courses(view, slope.s0, slope.s1, slope.t0, slope.t1, slope.light, slope.eaveFirst);
    }
    if (slope.outline) {
      ctx.restore();
    }
  }
  if (sod) {
    sodCover(house, slopes, u0, u1, eave);
  }
  // Weathering across the whole roof: lighter and darker patches, and on an old roof moss in damp patches.
  mottle(ctx, 0, 0, house.w, house.h, seed + 23, {
    scale: PX_PER_SQUARE * 0.6,
    light: 35,
    dark: 45,
    stain:
      house.condition === 'kept'
        ? undefined
        : { color: [79, 106, 42], cover: house.condition === 'ruined' ? 0.22 : 0.12, alpha: 140 },
  });
  if (snow) {
    snowCover(house, u0, u1, eave, ridge);
  }
  ridges(house, slopes, u0, u1, eave, snow);
  if (sod && house.condition !== 'kept') {
    roofBushes(house, u0, u1, eave, snow);
  }
  ctx.restore();
  box(house, u0, eave, u1, breadth - eave);
  ctx.strokeStyle = softInk(r.ink, 0.55);
  ctx.lineWidth = ink * 0.7;
  ctx.stroke();
  if (holes.length && logs) {
    gapEdges(house, holes);
  } else if (holes.length) {
    structure(house, holes, u0, u1, eave);
    for (const hole of holes) {
      raggedEdge(house, hole);
    }
  }
}

/** The edges of the gaps in a roof of logs: the roof's thickness in shadow within them, and their outline. */
function gapEdges(house: House, gaps: Point[][]): void {
  const { ctx, ink } = house;
  for (const gap of gaps) {
    ctx.save();
    tracePolygon(ctx, gap);
    ctx.clip();
    ctx.translate(ink * 1.5, ink * 2);
    tracePolygon(ctx, gap);
    ctx.strokeStyle = rgba('#000000', 0.35);
    ctx.lineWidth = PX_PER_SQUARE * 0.1;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    tracePolygon(ctx, gap);
    ctx.strokeStyle = rgba(LOG_WOOD.ink, 0.8);
    ctx.lineWidth = ink * 0.6;
    ctx.stroke();
  }
}

/**
 * One or two small bushes rooted in an old sod roof's turf, away from its eaves, each its own size; none on a small
 * roof that has no room for them.
 */
function roofBushes(house: House, u0: number, u1: number, eave: number, snow: boolean): void {
  const { ctx, breadth, seed } = house;
  const rand = random(seed + 171);
  const room = PX_PER_SQUARE * 0.55;
  const v1 = breadth - eave;
  if (u1 - u0 < room * 2 || v1 - eave < room * 2) {
    return;
  }
  for (let i = 0, n = wholeBetween(rand, 1, 2); i < n; i++) {
    const p = house.at(between(rand, u0 + room, u1 - room), between(rand, eave + room, v1 - room));
    roofBush(ctx, p.x, p.y, PX_PER_SQUARE * between(rand, 0.26, 0.4), seed + 173 + i, snow);
  }
}

/**
 * The ridge, and the hips running down from its ends to the corners (on a pyramid from the top to them): a band of
 * the roof's color, lighter on thatch and darker on the rest, under snow white; on a sod roof faint, under the grass.
 * A shed roof has a capping along its upper edge instead.
 */
function ridges(
  house: House,
  slopes: Slope[],
  u0: number,
  u1: number,
  eave: number,
  snow: boolean,
): void {
  const { ctx, roof: r, ink, breadth } = house;
  const ridge = breadth / 2;
  const half = PX_PER_SQUARE * 0.06;
  // On a sod roof the grass grows over them: only a darker line in it.
  const sod = house.roofKind === 'sod';
  const color = snow
    ? '#eef3f6'
    : sod
      ? rgba(r.ink, 0.16)
      : shade(r.color, house.roofKind === 'thatch' ? 0.15 : -0.3);
  /** The band, filled and inked. */
  const band = () => {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = sod ? rgba(r.ink, 0.12) : softInk(r.ink, 0.45);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
  };
  if (house.roofShape === 'shed') {
    // A shed roof's capping along its upper edge, at the front.
    box(house, u0, breadth - eave - half * 2, u1, breadth - eave);
    band();
    return;
  }
  // A hipped or pyramid roof's ends: the ridge between them, a hip from each end to the two corners next to it.
  const ends = slopes.filter((s) => s.end);
  const a = ends.length ? ends[0].t1 : u0;
  const b = ends.length ? ends[1].t0 : u1;
  if (b > a) {
    box(house, a, ridge - half, b, ridge + half);
    band();
  }
  if (!ends.length) {
    return;
  }
  for (const [from, to] of [
    [
      { x: u0, y: eave },
      { x: a, y: ridge },
    ],
    [
      { x: u0, y: breadth - eave },
      { x: a, y: ridge },
    ],
    [
      { x: u1, y: eave },
      { x: b, y: ridge },
    ],
    [
      { x: u1, y: breadth - eave },
      { x: b, y: ridge },
    ],
  ]) {
    const p = house.at(from.x, from.y);
    const q = house.at(to.x, to.y);
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const nx = (-(q.y - p.y) / length) * half;
    const ny = ((q.x - p.x) / length) * half;
    tracePolygon(ctx, [
      { x: p.x + nx, y: p.y + ny },
      { x: q.x + nx, y: q.y + ny },
      { x: q.x - nx, y: q.y - ny },
      { x: p.x - nx, y: p.y - ny },
    ]);
    band();
  }
}

/**
 * A sod roof's turf over its logs: grass, lighter on the slopes facing the light and darker on the others, thin in
 * patches where the logs show, and a log along each eave holding it.
 */
function sodCover(house: House, slopes: Slope[], u0: number, u1: number, eave: number): void {
  const { ctx, breadth, roof: r, seed } = house;
  const v1 = breadth - eave;
  const corners = [house.at(u0, eave), house.at(u1, v1)];
  const x0 = Math.min(corners[0].x, corners[1].x);
  const y0 = Math.min(corners[0].y, corners[1].y);
  turf(
    ctx,
    x0,
    y0,
    Math.max(corners[0].x, corners[1].x) - x0,
    Math.max(corners[0].y, corners[1].y) - y0,
    r.color,
    seed + 41,
    house.condition,
  );
  for (const slope of slopes) {
    const view = along(house, slope);
    if (slope.outline) {
      tracePolygon(
        ctx,
        slope.outline.map((p) => house.at(p.x, p.y)),
      );
    } else {
      box(view, slope.s0, slope.t0, slope.s1, slope.t1);
    }
    ctx.fillStyle = rgba(slope.light > 0 ? '#fff6d8' : '#000000', Math.abs(slope.light) * 1.2);
    ctx.fill();
  }
  // The logs along the eaves: the two long ones (a shed roof's lower one only), and the ends' of a hipped roof.
  const log = PX_PER_SQUARE * LOG_WIDTH;
  const logs: [number, number, number, number][] = [[u0, eave + log / 2, u1, eave + log / 2]];
  if (house.roofShape !== 'shed') {
    logs.push([u0, v1 - log / 2, u1, v1 - log / 2]);
  }
  if (slopes.some((s) => s.end)) {
    logs.push([u0 + log / 2, eave, u0 + log / 2, v1], [u1 - log / 2, eave, u1 - log / 2, v1]);
  }
  for (const [ua, va, ub, vb] of logs) {
    beam(house, house.at(ua, va), house.at(ub, vb), log, {}, LOG_WOOD);
  }
}

/**
 * Grass over the area from (x, y), {@code width} by {@code height}, within the current clip, as {@link grass} has it
 * for the building's condition: none where it is missing, so what is beneath shows. Does nothing where there is no
 * offscreen canvas (tests).
 */
function turf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  seed: number,
  condition: string,
): void {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const texture = scratch(w, h);
  if (!texture) {
    return;
  }
  const image = texture.createImageData(w, h);
  const rgbOf = (hex: string) => {
    const n = parseInt(hex.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const base = rgbOf(color);
  const dry = rgbOf(DRY_GRASS);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const tuft = grass(x + i, y + j, seed, condition);
      if (tuft === null) {
        continue;
      }
      const light = tuft.light;
      const k = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) {
        const hue = base[c] + (dry[c] - base[c]) * tuft.dry;
        image.data[k + c] = light > 0 ? hue + (255 - hue) * light : hue * (1 + light);
      }
      image.data[k + 3] = 255;
    }
  }
  texture.putImageData(image, 0, 0);
  ctx.drawImage(texture.canvas, x, y, w, h);
}

/** The color of a sod roof's long grass where its tips have dried. */
export const DRY_GRASS = '#b3a35c';

/**
 * A sod roof's grass at (x, y) in the picture at full size, on a building in the given condition: how much lighter or
 * darker it is there, and how dry (0 to 1). Kept short on a kept roof, in tufts and blades; long on a weathered or
 * ruined one, in tussocks with shadowed hollows between them, a little drier in places, its tips dry here and there.
 * Only on a ruin is it missing in
 * patches (null there), the logs beneath showing, darker where the turf ends.
 */
export function grass(
  x: number,
  y: number,
  seed: number,
  condition: string,
): { light: number; dry: number } | null {
  const blades = (unitHash(Math.round(x), Math.round(y), seed + 3) - 0.5) * 0.3;
  if (condition === 'kept') {
    return {
      light:
        perlin(x, y, PX_PER_SQUARE * 0.3, seed + 2) * 0.25 +
        perlin(x, y, PX_PER_SQUARE * 0.05, seed + 4) * 0.3 +
        blades,
      dry: 0,
    };
  }
  let edge = 0;
  if (condition === 'ruined') {
    const cover =
      perlin(x, y, PX_PER_SQUARE * 0.5, seed) + perlin(x, y, PX_PER_SQUARE * 0.15, seed + 1) * 0.3;
    if (cover < BARE_TURF) {
      return null;
    }
    edge = cover < BARE_TURF + 0.04 ? 0.3 : 0;
  }
  const tussock = perlin(x, y, PX_PER_SQUARE * 0.1, seed + 5);
  const tip = unitHash(Math.round(x), Math.round(y), seed + 7);
  return {
    light:
      perlin(x, y, PX_PER_SQUARE * 0.3, seed + 2) * 0.18 +
      tussock * 0.2 -
      Math.max(0, -0.12 - tussock) * 0.7 +
      blades * 1.3 -
      edge,
    dry:
      Math.max(0, Math.min(0.3, (perlin(x, y, PX_PER_SQUARE * 0.5, seed + 6) - 0.1) * 1.5)) +
      (tip > 0.88 ? 0.3 : 0),
  };
}

/**
 * Snow lying on the roof in patches with crisp edges: irregular drifts, each with a thin blue shadow along its lower
 * right edge, lying thicker where the noise is high and leaving the roof bare where it is low. The shaded slope's snow
 * is a little bluer.
 */
function snowCover(house: House, u0: number, u1: number, eave: number, ridge: number): void {
  const { ctx, length, breadth, rand, seed } = house;
  const v1 = breadth - eave;
  // A shed roof is one slope, all of it facing the light.
  const shed = house.roofShape === 'shed';
  // Each drift stays on its own slope.
  const clamp = (p: Point, top: number, bottom: number): Point =>
    house.at(Math.min(u1, Math.max(u0, p.x)), Math.min(bottom, Math.max(top, p.y)));
  const drifts: { outline: Point[]; shaded: boolean }[] = [];
  const count = Math.round(((length * breadth) / PX_PER_SQUARE ** 2) * 2) + 2;
  for (let i = 0, tries = 0; drifts.length < count && tries < count * 6; tries++) {
    const u = between(rand, u0, u1);
    const v = between(rand, eave, v1);
    if (perlin(u, v, PX_PER_SQUARE * 1.4, seed + 13) < -0.15) {
      continue;
    }
    const rx = PX_PER_SQUARE * between(rand, 0.45, 0.9);
    const ry = PX_PER_SQUARE * between(rand, 0.3, 0.55);
    const shaded = !shed && v > ridge;
    drifts.push({
      // Every eighth point of the shore is smooth enough for a drift, and keeps big roofs quick to draw.
      outline: shore(u, v, rx, ry, seed + 31 + i++, rand, 0.7)
        .filter((_, k) => k % 8 === 0)
        .map((p) => (shaded ? clamp(p, ridge, v1) : clamp(p, eave, shed ? v1 : ridge))),
      shaded,
    });
  }
  // Shadows first, so where drifts overlap they merge into one patch with a single edge.
  for (const drift of drifts) {
    tracePolygon(
      ctx,
      drift.outline.map((p) => ({ x: p.x + house.ink * 1.2, y: p.y + house.ink * 1.4 })),
    );
    ctx.fillStyle = rgba('#7d93a8', 0.55);
    ctx.fill();
  }
  for (const drift of drifts) {
    tracePolygon(ctx, drift.outline);
    ctx.fillStyle = drift.shaded ? '#dfe8f0' : '#f7fafc';
    ctx.fill();
  }
  // Snow along the ridge, where it lies thickest: between a hipped roof's hips, none on a pyramid or shed roof.
  const reach = house.roofShape === 'hipped' ? ridge - eave : 0;
  if (shed || house.roofShape === 'pyramid' || u1 - reach <= u0 + reach) {
    return;
  }
  for (const [from, to, color] of [
    [ridge - PX_PER_SQUARE * 0.22, ridge, '#f7fafc'],
    [ridge, ridge + PX_PER_SQUARE * 0.22, '#dfe8f0'],
  ] as const) {
    box(house, u0 + reach, from, u1 - reach, to);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

/**
 * Courses of the roof's covering between eave and ridge on one slope. Each course is a little higher or lower than the
 * next, each shingle, slate or tile its own width and shade, lighter or darker in patches across the roof where the
 * weather has bleached or stained it; on an old roof some pieces are missing and lichen grows. Thatch lies in layers
 * with wavy lower edges.
 */
function courses(
  house: House,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  light: number,
  eaveFirst: boolean,
): void {
  const { ctx, roof: r, rand, ink, seed, condition } = house;
  const thatch = house.roofKind === 'thatch';
  const base = PX_PER_SQUARE * (thatch ? 0.16 : 0.14);
  // The eaves are towards v0 on the back slope and towards v1 on the front one.
  const backSlope = eaveFirst;
  /** The weather's patches: a gentle tone across the roof. */
  const patches = (u: number, v: number) => perlin(u, v, PX_PER_SQUARE * 1.6, seed + 3) * 0.1;
  const missing = condition === 'ruined' ? 0.018 : condition === 'weathered' ? 0.007 : 0;
  ctx.lineWidth = ink * 0.45;
  for (let v = v0, row = 0; v < v1; row++) {
    const step = base * between(rand, 0.85, 1.15);
    const top = Math.min(v + step, v1);
    const edge = backSlope ? v : top;
    if (thatch) {
      // Layers of straw: each course a little lighter or darker, its lower edge wavy and shadowed, strokes down it.
      box(house, u0, v, u1, top);
      ctx.fillStyle = rgba(shade(r.color, light + patches(u0, v) + between(rand, -0.1, 0.1)), 0.7);
      ctx.fill();
      ctx.strokeStyle = rgba(r.ink, 0.28);
      ctx.lineWidth = ink;
      ctx.beginPath();
      for (let u = u0; u <= u1; u += PX_PER_SQUARE * 0.1) {
        const wave = perlin(u, edge, PX_PER_SQUARE * 0.5, seed + row) * step * 0.25;
        const p = house.at(u, edge + (backSlope ? wave : -wave));
        if (u === u0) {
          ctx.moveTo(p.x, p.y);
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
      ctx.lineWidth = ink * 0.45;
      for (let u = u0; u < u1; u += PX_PER_SQUARE * between(rand, 0.035, 0.07)) {
        const lean = perlin(u, v, PX_PER_SQUARE, seed) * step * 0.3;
        const a = house.at(u, v + step * between(rand, 0, 0.3));
        const b = house.at(Math.min(u1, Math.max(u0, u + lean)), top);
        ctx.strokeStyle = rgba(r.ink, between(rand, 0.15, 0.4));
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      v = top;
      continue;
    }
    for (let u = u0 - (row % 2 ? base * between(rand, 0.3, 0.7) : 0); u < u1;) {
      const width =
        PX_PER_SQUARE *
        (house.roofKind === 'tiles'
          ? between(rand, 0.15, 0.17)
          : house.roofKind === 'slate'
            ? between(rand, 0.13, 0.22)
            : between(rand, 0.1, 0.24));
      const a = Math.max(u0, u);
      const b = Math.min(u1, u + width);
      u += width;
      // The piece's lower edge sits a little out of line with its neighbours'.
      const sag = between(rand, -0.06, 0.06) * step;
      const low = backSlope ? v + sag : top + sag;
      const high = backSlope ? top : v;
      const odd = rand() < 0.05 ? between(rand, -0.18, 0.18) : 0;
      tracePolygon(ctx, [house.at(a, high), house.at(b, high), house.at(b, low), house.at(a, low)]);
      if (rand() < missing) {
        // A missing piece: the dark gap under it.
        ctx.fillStyle = shade(r.color, -0.55);
        ctx.fill();
        continue;
      }
      ctx.fillStyle = shade(
        r.color,
        light + patches((a + b) / 2, v) + between(rand, -0.1, 0.08) + odd,
      );
      ctx.fill();
      ctx.strokeStyle = rgba(r.ink, house.roofKind === 'tiles' ? 0.6 : 0.45);
      ctx.stroke();
      if (house.roofKind === 'tiles') {
        // The curve of each tile, as a lighter line down its middle.
        const m0 = house.at((a + b) / 2, v);
        const m1 = house.at((a + b) / 2, top);
        ctx.strokeStyle = rgba(shade(r.color, 0.45), 0.5);
        ctx.beginPath();
        ctx.moveTo(m0.x, m0.y);
        ctx.lineTo(m1.x, m1.y);
        ctx.stroke();
      }
      if (missing && rand() < 0.08) {
        // Lichen on an old roof.
        const c = house.at(between(rand, a, b), between(rand, v, top));
        ctx.beginPath();
        ctx.arc(c.x, c.y, PX_PER_SQUARE * between(rand, 0.012, 0.03), 0, Math.PI * 2);
        ctx.fillStyle = rgba('#b5b45a', 0.55);
        ctx.fill();
      }
    }
    // The shadow each course casts on the one below it, along its lower edge.
    const e0 = house.at(u0, edge);
    const e1 = house.at(u1, edge);
    ctx.strokeStyle = rgba(r.ink, 0.3);
    ctx.lineWidth = ink * 0.8;
    ctx.beginPath();
    ctx.moveTo(e0.x, e0.y);
    ctx.lineTo(e1.x, e1.y);
    ctx.stroke();
    ctx.lineWidth = ink * 0.45;
    v = top;
  }
}

/**
 * Logs side by side as {@code layout} has them, each running from the eave to the ridge: each its own shade, round (lit
 * along one side, shaded along the other), its bark streaked.
 */
function logsOf(
  house: House,
  layout: readonly [number, number][],
  t0: number,
  t1: number,
  light: number,
): void {
  const { ctx, rand, ink } = house;
  const wood = house.roofKind === 'sod' ? LOG_WOOD : house.roof;
  for (const [a, b] of layout) {
    const w = b - a;
    box(house, a, t0, b, t1);
    ctx.fillStyle = shade(wood.color, light + between(rand, -0.08, 0.06));
    ctx.fill();
    box(house, a + w * 0.2, t0, a + w * 0.45, t1);
    ctx.fillStyle = rgba(shade(wood.color, 0.4), 0.35);
    ctx.fill();
    box(house, a + w * 0.72, t0, b, t1);
    ctx.fillStyle = rgba(wood.ink, 0.22);
    ctx.fill();
    ctx.strokeStyle = rgba(wood.ink, 0.35);
    ctx.lineWidth = ink * 0.4;
    for (let k = 0, n = wholeBetween(rand, 2, 5); k < n; k++) {
      const across = between(rand, a + w * 0.15, b - w * 0.15);
      const from = between(rand, Math.min(t0, t1), Math.max(t0, t1));
      const p = house.at(across, from);
      const to = Math.min(Math.max(t0, t1), from + PX_PER_SQUARE * between(rand, 0.08, 0.25));
      const q = house.at(across, to);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    box(house, a, t0, b, t1);
    ctx.strokeStyle = rgba(wood.ink, 0.6);
    ctx.lineWidth = ink * 0.45;
    ctx.stroke();
  }
}

const WOOD = '#6b4a2c';
const WOOD_INK = '#2a1a0c';

/**
 * A beam from a to b, {@code width} wide, with its shadow, a lit edge and grain, and a splintered end where it broke.
 */
function beam(
  { ctx, rand, ink }: Pick<House, 'ctx' | 'rand' | 'ink'>,
  a: Point,
  b: Point,
  width: number,
  ends: { splinterA?: boolean; splinterB?: boolean } = {},
  wood = { color: WOOD, ink: WOOD_INK },
): void {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const dx = (b.x - a.x) / len;
  const dy = (b.y - a.y) / len;
  const nx = -dy * (width / 2);
  const ny = dx * (width / 2);
  /** The end at p: square, or splintered, its teeth pointing along {@code out}. */
  const end = (p: Point, out: number, splinter: boolean | undefined, first: boolean): Point[] => {
    if (!splinter) {
      return first
        ? [
            { x: p.x + nx, y: p.y + ny },
            { x: p.x - nx, y: p.y - ny },
          ].reverse()
        : [
            { x: p.x + nx, y: p.y + ny },
            { x: p.x - nx, y: p.y - ny },
          ];
    }
    const teeth = Array.from({ length: 5 }, (_, i) => {
      const k = 1 - (i / 4) * 2;
      const reach = (i % 2 ? 0.2 : 1) * width * between(rand, 0.6, 1.6) * out;
      return { x: p.x + nx * k + dx * reach, y: p.y + ny * k + dy * reach };
    });
    return first ? teeth.reverse() : teeth;
  };
  const outline = [...end(a, -1, ends.splinterA, true), ...end(b, 1, ends.splinterB, false)];
  const shadowAt = (q: Point) => ({ x: q.x + ink * 2, y: q.y + ink * 2.4 });
  tracePolygon(ctx, outline.map(shadowAt));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fill();
  tracePolygon(ctx, outline);
  ctx.fillStyle = shade(wood.color, between(rand, -0.12, 0.1));
  ctx.fill();
  // The lit edge, towards the top left, and a line of grain.
  const lit = nx + ny < 0 ? 1 : -1;
  ctx.strokeStyle = rgba('#c9a27a', 0.5);
  ctx.lineWidth = ink * 0.5;
  ctx.beginPath();
  ctx.moveTo(a.x + nx * lit * 0.7, a.y + ny * lit * 0.7);
  ctx.lineTo(b.x + nx * lit * 0.7, b.y + ny * lit * 0.7);
  ctx.stroke();
  ctx.strokeStyle = rgba(wood.ink, 0.45);
  ctx.lineWidth = ink * 0.3;
  ctx.beginPath();
  ctx.moveTo(a.x - nx * lit * 0.2, a.y - ny * lit * 0.2);
  ctx.lineTo(b.x - nx * lit * 0.2, b.y - ny * lit * 0.2);
  ctx.stroke();
  tracePolygon(ctx, outline);
  ctx.strokeStyle = wood.ink;
  ctx.lineWidth = ink * 0.5;
  ctx.stroke();
}

/**
 * What shows through the holes of a fallen-in roof: the dark inside under the roof's edge, beams and debris fallen to
 * the floor, the purlins, the rafters from eave to eave (some snapped, some gone), the ridge beam (perhaps broken) and
 * what is left of the battens the covering hung on.
 */
function structure(house: House, holes: Point[][], u0: number, u1: number, eave: number): void {
  const { ctx, breadth, rand, ink, roof: r } = house;
  const ridge = breadth / 2;
  const v1 = breadth - eave;
  ctx.save();
  ctx.beginPath();
  for (const hole of holes) {
    hole.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }
  ctx.clip();
  // The roof's thickness shades the inside along the holes' edges, more to the bottom right.
  for (const hole of holes) {
    ctx.save();
    ctx.translate(ink * 1.5, ink * 2);
    for (const [width, alpha] of [
      [0.16, 0.14],
      [0.07, 0.22],
    ] as const) {
      tracePolygon(ctx, hole);
      ctx.strokeStyle = rgba('#000000', alpha);
      ctx.lineWidth = PX_PER_SQUARE * width;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }
  // Beams and pieces of the covering fallen to the floor below.
  for (const hole of holes) {
    const xs = hole.map((p) => p.x);
    const ys = hole.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // What lies on the floor stays within the hole's box (and so on the picture); the hole's outline clips it anyway.
    const within = (p: Point): Point => ({
      x: Math.min(x1, Math.max(x0, p.x)),
      y: Math.min(y1, Math.max(y0, p.y)),
    });
    for (let i = 0, n = wholeBetween(rand, 4, 9); i < n; i++) {
      const c = { x: between(rand, x0, x1), y: between(rand, y0, y1) };
      const s = PX_PER_SQUARE * between(rand, 0.04, 0.09);
      const a = rand() * Math.PI;
      tracePolygon(
        ctx,
        [0, 1.7, 3.1, 4.6].map((k) =>
          within({
            x: c.x + Math.cos(a + k) * s * between(rand, 0.6, 1.2),
            y: c.y + Math.sin(a + k) * s * between(rand, 0.6, 1.2),
          }),
        ),
      );
      ctx.fillStyle = shade(r.color, between(rand, -0.35, -0.1));
      ctx.fill();
      ctx.strokeStyle = rgba(r.ink, 0.7);
      ctx.lineWidth = ink * 0.35;
      ctx.stroke();
    }
    for (let i = 0, n = wholeBetween(rand, 1, 2); i < n; i++) {
      const c = { x: between(rand, x0, x1), y: between(rand, y0, y1) };
      const half = PX_PER_SQUARE * between(rand, 0.2, 0.5);
      const a = rand() * Math.PI;
      // The beam's ends kept far enough inside that its width and splinters stay within the box too.
      const width = PX_PER_SQUARE * 0.06;
      const inset = width * 2;
      const inner = (p: Point): Point => ({
        x: Math.min(x1 - inset, Math.max(x0 + inset, p.x)),
        y: Math.min(y1 - inset, Math.max(y0 + inset, p.y)),
      });
      beam(
        house,
        inner({ x: c.x - Math.cos(a) * half, y: c.y - Math.sin(a) * half }),
        inner({ x: c.x + Math.cos(a) * half, y: c.y + Math.sin(a) * half }),
        width,
        { splinterA: rand() < 0.6, splinterB: rand() < 0.6 },
      );
    }
  }
  // Purlins along the slopes, under the rafters.
  for (const v of [breadth * 0.28, breadth * 0.72]) {
    beam(house, house.at(u0, v), house.at(u1, v), PX_PER_SQUARE * 0.08);
  }
  // Rafters from eave to eave: some snapped, their ends splintered, a few gone.
  const spacing = PX_PER_SQUARE * 0.5;
  for (
    let u = u0 + spacing * between(rand, 0.3, 0.7);
    u < u1 - PX_PER_SQUARE * 0.1;
    u += spacing * between(rand, 0.9, 1.1)
  ) {
    const fate = rand();
    if (fate < 0.12) {
      continue;
    }
    const width = PX_PER_SQUARE * 0.07;
    if (fate < 0.45) {
      const at = between(rand, eave + PX_PER_SQUARE * 0.2, v1 - PX_PER_SQUARE * 0.2);
      const gap = PX_PER_SQUARE * between(rand, 0.1, 0.5);
      // Each piece only where it has some length left: a break near the eave leaves none on that side, and a
      // splintered end must not reach past the eave.
      const room = PX_PER_SQUARE * 0.15;
      if (at - gap / 2 > eave + room) {
        beam(house, house.at(u, eave), house.at(u, at - gap / 2), width, { splinterB: true });
      }
      if (at + gap / 2 < v1 - room) {
        beam(house, house.at(u, at + gap / 2), house.at(u, v1), width, { splinterA: true });
      }
    } else {
      beam(house, house.at(u, eave), house.at(u, v1), width);
    }
  }
  // The ridge beam, perhaps broken.
  const width = PX_PER_SQUARE * 0.1;
  if (rand() < 0.4) {
    const at = between(rand, u0 + (u1 - u0) * 0.25, u1 - (u1 - u0) * 0.25);
    const gap = PX_PER_SQUARE * between(rand, 0.15, 0.4);
    beam(house, house.at(u0, ridge), house.at(at - gap / 2, ridge), width, { splinterB: true });
    beam(house, house.at(at + gap / 2, ridge), house.at(u1, ridge), width, { splinterA: true });
  } else {
    beam(house, house.at(u0, ridge), house.at(u1, ridge), width);
  }
  // What is left of the battens: lengths of them, broken off, with gaps.
  const step = PX_PER_SQUARE * (house.roofKind === 'thatch' ? 0.3 : 0.14);
  for (let v = eave + step / 2; v < v1; v += step) {
    for (let u = u0; u < u1;) {
      const run = PX_PER_SQUARE * between(rand, 0.2, 0.9);
      if (rand() < 0.45) {
        // A length that would end just short of the gable runs on to it, square: a splintered end there would
        // reach past the roof.
        const end = u + run > u1 - PX_PER_SQUARE * 0.1 ? u1 : u + run;
        beam(house, house.at(u, v), house.at(end, v), PX_PER_SQUARE * 0.03, {
          splinterA: u > u0,
          splinterB: end < u1,
        });
      }
      u += run + PX_PER_SQUARE * between(rand, 0.1, 0.5);
    }
  }
  ctx.restore();
}

/**
 * The broken edge of a hole: inked with several thin, slightly shifted lines rather than one clean one, and ragged
 * with what hangs into it: straw from thatch, or broken ends of shingles, slates and tiles.
 */
function raggedEdge(house: House, hole: Point[]): void {
  const { ctx, rand, ink, roof: r } = house;
  const cx = hole.reduce((t, p) => t + p.x, 0) / hole.length;
  const cy = hole.reduce((t, p) => t + p.y, 0) / hole.length;
  for (const [shift, alpha, width] of [
    [0, 0.8, 0.5],
    [0.9, 0.4, 0.35],
    [1.6, 0.25, 0.3],
  ] as const) {
    tracePolygon(
      ctx,
      hole.map((p) => ({
        x: p.x + (rand() - 0.5) * ink * shift * 2,
        y: p.y + (rand() - 0.5) * ink * shift * 2,
      })),
    );
    ctx.strokeStyle = rgba(r.ink, alpha);
    ctx.lineWidth = ink * width;
    ctx.stroke();
  }
  for (let i = 0; i < hole.length; i += wholeBetween(rand, 2, 4)) {
    const p = hole[i];
    const out = Math.hypot(p.x - cx, p.y - cy) || 1;
    const inx = (cx - p.x) / out;
    const iny = (cy - p.y) / out;
    if (house.roofKind === 'thatch') {
      // Straw hanging into the hole, every which way.
      const reach = PX_PER_SQUARE * between(rand, 0.04, 0.16);
      const a = Math.atan2(iny, inx) + between(rand, -0.7, 0.7);
      ctx.strokeStyle = rgba(shade(r.color, between(rand, -0.25, 0.2)), 0.9);
      ctx.lineWidth = ink * between(rand, 0.3, 0.6);
      ctx.beginPath();
      ctx.moveTo(p.x - inx * ink, p.y - iny * ink);
      ctx.lineTo(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach);
      ctx.stroke();
    } else if (rand() < 0.5) {
      // The broken end of a piece of the covering, jutting into the hole.
      const reach = PX_PER_SQUARE * between(rand, 0.025, 0.07);
      const side = PX_PER_SQUARE * between(rand, 0.02, 0.05);
      tracePolygon(ctx, [
        { x: p.x - iny * side, y: p.y + inx * side },
        {
          x: p.x + inx * reach + iny * between(rand, -1, 1) * side * 0.5,
          y: p.y + iny * reach - inx * between(rand, -1, 1) * side * 0.5,
        },
        { x: p.x + iny * side, y: p.y - inx * side },
      ]);
      ctx.fillStyle = shade(r.color, between(rand, -0.2, 0.1));
      ctx.fill();
      ctx.strokeStyle = rgba(r.ink, 0.8);
      ctx.lineWidth = ink * 0.35;
      ctx.stroke();
    }
  }
}
