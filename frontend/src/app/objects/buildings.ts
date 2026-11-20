import { between, perlin, random, Random, wholeBetween } from './noise';
import {
  baseSpec,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectWall,
  ObjectSpec,
  PX_PER_SQUARE,
  rgba,
  Settings,
  shade,
  text,
} from './object-generator';
import { mottle, softInk, withCastShadow } from './realism';
import { cloud, Point, shore, traceLobed, tracePolygon } from './shapes';
import { CONDITION_OPTIONS, CONDITIONS, cracks } from './statues';

/**
 * Cottages, houses and halls seen from above: a gabled roof with its ridge along the longer side and chimneys at the
 * gable ends and along the walls, or the inside without the roof (floor, walls, door, windows and a hearth under each
 * chimney). An old and broken one has a caved-in roof, gaps in its walls and rubble inside.
 */

interface Walls {
  label: string;
  name: string;
  /** The wall's color, and that of its joints or beams. */
  color: string;
  line: string;
  /** How thick the walls are, in squares, as seen inside. */
  thickness: number;
  /** The chimneys: stone, or brick for timber-framed houses. */
  chimney: string;
  /** The floor inside: planks or flagstones. */
  floor: 'planks' | 'flags';
}

export const WALLS: Record<string, Walls> = {
  wood: {
    label: 'Wooden',
    name: 'wooden',
    color: '#8a5f38',
    line: '#4a2f18',
    thickness: 0.15,
    chimney: '#8a8680',
    floor: 'planks',
  },
  stone: {
    label: 'Stone',
    name: 'stone',
    color: '#6f6a62',
    line: '#2f2c28',
    thickness: 0.25,
    chimney: '#8a8680',
    floor: 'flags',
  },
  timber: {
    label: 'Timber-framed',
    name: 'timber-framed',
    color: '#e8e0cc',
    line: '#4a3420',
    thickness: 0.18,
    chimney: '#9c4a32',
    floor: 'planks',
  },
};

interface Roof {
  label: string;
  color: string;
  ink: string;
}

export const ROOFS: Record<string, Roof> = {
  thatch: { label: 'Thatch', color: '#c9a65a', ink: '#6a5228' },
  shingles: { label: 'Wooden shingles', color: '#7a5638', ink: '#3a2614' },
  slate: { label: 'Slate', color: '#56606e', ink: '#262c35' },
  tiles: { label: 'Clay tiles', color: '#a84a2c', ink: '#4f1f10' },
};

const wallsOf = (s: Settings) => WALLS[text(s, 'walls')] ?? WALLS['wood'];
const roofOf = (s: Settings) => ROOFS[text(s, 'roof')] ?? ROOFS['thatch'];
const roofKey = (s: Settings) => (ROOFS[text(s, 'roof')] ? text(s, 'roof') : 'thatch');
const conditionOf = (s: Settings) =>
  CONDITIONS[text(s, 'condition')] ? text(s, 'condition') : 'kept';
const showsRoof = (s: Settings) => text(s, 'view') !== 'inside';
/** The roof is a picture of its own, over the tokens, and the inside the picture beneath them. */
const layered = (s: Settings) => text(s, 'view') === 'layered';
const chimneysOf = (s: Settings) => Math.round(numberSetting(BUILDINGS, 'chimneys', s));

export const BUILDINGS: ObjectGenerator = {
  id: 'building',
  label: 'Buildings',
  fields: [
    {
      key: 'walls',
      label: 'Walls',
      type: 'select',
      options: Object.entries(WALLS).map(([value, w]) => ({ value, label: w.label })),
    },
    {
      key: 'roof',
      label: 'Roof',
      type: 'select',
      options: Object.entries(ROOFS).map(([value, r]) => ({ value, label: r.label })),
    },
    { key: 'width', label: 'Width (squares)', type: 'number', min: 2, max: 16, step: 0.5 },
    { key: 'height', label: 'Depth (squares)', type: 'number', min: 2, max: 16, step: 0.5 },
    { key: 'chimneys', label: 'Chimneys', type: 'number', min: 0, max: 4, step: 1 },
    {
      key: 'view',
      label: 'Shown',
      type: 'select',
      options: [
        { value: 'roof', label: 'From outside, with its roof' },
        { value: 'inside', label: 'Inside, without the roof' },
        { value: 'layered', label: 'Inside, with the roof over the tokens' },
      ],
    },
    { key: 'condition', label: 'Condition', type: 'select', options: CONDITION_OPTIONS },
    {
      key: 'smoke',
      label: 'Smoke from the chimneys',
      type: 'checkbox',
      showIf: (s) => showsRoof(s) && chimneysOf(s) > 0 && conditionOf(s) !== 'ruined',
    },
    { key: 'snow', label: 'Snow on the roof', type: 'checkbox', showIf: showsRoof },
  ],
  defaults: {
    walls: 'wood',
    roof: 'thatch',
    width: 4,
    height: 3,
    chimneys: 1,
    view: 'roof',
    condition: 'kept',
    smoke: false,
    snow: false,
  },

  spec(settings: Settings): ObjectSpec {
    const width = numberSetting(BUILDINGS, 'width', settings);
    const height = numberSetting(BUILDINGS, 'height', settings);
    const area = width * height;
    const kind = area <= 16 ? 'cottage' : area <= 48 ? 'house' : 'hall';
    const ruined = conditionOf(settings) === 'ruined';
    const outside = showsRoof(settings) && !layered(settings);
    return baseSpec({
      name: `${ruined ? 'ruined ' : ''}${wallsOf(settings).name} ${kind}`,
      width,
      height,
      color: outside ? roofOf(settings).color : wallsOf(settings).color,
      // Seen from outside it is solid; inside, the walls are better drawn as walls on the map.
      blocksVision: outside,
      overhead: layered(settings),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const house = houseOf(ctx, settings, seed);
    shadow(house);
    if (!showsRoof(settings) || layered(settings)) {
      interior(house);
      return;
    }
    if (house.condition === 'ruined') {
      // The inside shows where the roof has fallen in.
      interior(house);
    }
    roofTop(house, settings);
  },

  /** The roof of a layered house, over the tokens; its holes, when it has fallen in, show the inside beneath. */
  drawOverhead(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    roofTop(houseOf(ctx, settings, seed), settings);
  },

  /**
   * Seen from inside (with or without the roof over the tokens): its walls as map walls along their middle, with the
   * door, closed, and the windows, open, where the picture has them, and gaps where a ruin's walls have fallen.
   * Seen from outside it brings none: the whole house blocks the view.
   */
  walls(settings: Settings, seed: number): ObjectWall[] {
    if (showsRoof(settings) && !layered(settings)) {
      return [];
    }
    const house = houseShape(settings, seed);
    return mapWalls(house, floorPlan(house));
  },
};

/** The roof with its chimneys, snow and smoke. */
function roofTop(house: House, settings: Settings): void {
  roof(house, flag(settings, 'snow'));
  chimneys(house, flag(settings, 'snow'));
  if (flag(settings, 'smoke') && house.condition !== 'ruined') {
    smoke(house);
  }
}

/** The house the settings describe, drawn on {@code ctx}. */
function houseOf(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): House {
  return { ...houseShape(settings, seed), ctx, rand: random(seed) };
}

/** The house the settings describe, without anything to draw it on. */
function houseShape(settings: Settings, seed: number): HouseShape {
  const w = numberSetting(BUILDINGS, 'width', settings) * PX_PER_SQUARE;
  const h = numberSetting(BUILDINGS, 'height', settings) * PX_PER_SQUARE;
  const across = w >= h;
  return {
    w,
    h,
    length: across ? w : h,
    breadth: across ? h : w,
    at: (u, v) => (across ? { x: u, y: v } : { x: v, y: u }),
    margin: PX_PER_SQUARE * 0.12,
    walls: wallsOf(settings),
    roof: roofOf(settings),
    roofKind: roofKey(settings),
    condition: conditionOf(settings),
    chimneys: chimneysOf(settings),
    seed,
    ink: Math.max(1.5, PX_PER_SQUARE * 0.02),
  };
}

/** A house as it is: its size, walls, roof and condition. */
interface HouseShape {
  w: number;
  h: number;
  /** Along the ridge, and across it, in pixels. */
  length: number;
  breadth: number;
  /** From the house's own coordinates (u along the ridge, v across it) to the picture's. */
  at: (u: number, v: number) => Point;
  /** Room round the walls for the shadow. */
  margin: number;
  walls: Walls;
  roof: Roof;
  roofKind: string;
  condition: string;
  chimneys: number;
  seed: number;
  ink: number;
}

/** A house to draw: its shape, the canvas, and the random numbers its looks are drawn with. */
interface House extends HouseShape {
  ctx: CanvasRenderingContext2D;
  rand: Random;
}

type Side = 'back' | 'front' | 'start' | 'end';

/**
 * Where the door, the windows and, in a ruin, the fallen stretches of the walls are, in the house's own coordinates
 * (u along the ridge, v across it): the same for its picture and its map walls.
 */
interface FloorPlan {
  door: { u: number; width: number };
  /** The door's opening, and where a ruin's walls have fallen, along a side. */
  gaps: { side: Side; from: number; to: number }[];
  /** The middle of each window in the long walls. */
  windows: { side: 'back' | 'front'; u: number }[];
}

/** Half a window's width, in pixels. */
const WINDOW_HALF = PX_PER_SQUARE * 0.25;

/** The house's floor plan, drawn from its seed. */
function floorPlan(house: HouseShape): FloorPlan {
  const { length, breadth, margin, condition } = house;
  const rand = random(house.seed + 211);
  const door = { u: length * between(rand, 0.25, 0.4), width: PX_PER_SQUARE * 0.8 };
  const gaps: FloorPlan['gaps'] = [{ side: 'front', from: door.u, to: door.u + door.width }];
  if (condition === 'ruined') {
    for (let i = 0, n = wholeBetween(rand, 1, 3); i < n; i++) {
      const side = (['back', 'front', 'start', 'end'] as const)[Math.floor(rand() * 4)];
      const span = side === 'start' || side === 'end' ? breadth : length;
      const from = span * between(rand, 0.2, 0.6);
      gaps.push({ side, from, to: from + PX_PER_SQUARE * between(rand, 0.6, 1.4) });
    }
  }
  // Every two squares or so along the long walls, clear of the door and of where the walls have fallen.
  const windows: FloorPlan['windows'] = [];
  for (const side of ['back', 'front'] as const) {
    for (
      let u = margin + PX_PER_SQUARE;
      u < length - margin - PX_PER_SQUARE * 0.5;
      u += PX_PER_SQUARE * 2
    ) {
      const nearDoor = side === 'front' && Math.abs(u - (door.u + door.width / 2)) < PX_PER_SQUARE;
      const fallen = gaps.some(
        (g) => g.side === side && u + WINDOW_HALF > g.from && u - WINDOW_HALF < g.to,
      );
      if (!nearDoor && !fallen) {
        windows.push({ side, u });
      }
    }
  }
  return { door, gaps, windows };
}

/**
 * The house's walls as map walls along the middle of the walls drawn, meeting at the corners: plain walls, broken by
 * the door (closed; a ruin's is gone), the windows (open) and the fallen stretches. In squares from the picture's
 * centre.
 */
function mapWalls(house: HouseShape, plan: FloorPlan): ObjectWall[] {
  const { length, breadth, margin, condition } = house;
  const middle = margin + (house.walls.thickness * PX_PER_SQUARE) / 2;
  const toSquares = (u: number, v: number) => {
    const p = house.at(u, v);
    const round = (n: number) => Math.round(n * 10_000) / 10_000;
    return {
      x: round((p.x - house.w / 2) / PX_PER_SQUARE),
      y: round((p.y - house.h / 2) / PX_PER_SQUARE),
    };
  };
  const result: ObjectWall[] = [];
  for (const side of ['back', 'front', 'start', 'end'] as const) {
    const along = side === 'back' || side === 'front';
    const end = (along ? length : breadth) - middle;
    const across =
      side === 'back'
        ? middle
        : side === 'front'
          ? breadth - middle
          : side === 'start'
            ? middle
            : length - middle;
    const point = (t: number) => (along ? toSquares(t, across) : toSquares(across, t));
    const openings: { from: number; to: number; kind: ObjectWall['kind'] | null; open: boolean }[] =
      [
        ...plan.gaps
          .filter((g) => g.side === side)
          .map((g) => {
            const isDoor = g.from === plan.door.u && side === 'front' && condition !== 'ruined';
            return { from: g.from, to: g.to, kind: isDoor ? ('DOOR' as const) : null, open: false };
          }),
        ...plan.windows
          .filter((w) => w.side === side)
          .map((w) => ({
            from: w.u - WINDOW_HALF,
            to: w.u + WINDOW_HALF,
            kind: 'WINDOW' as const,
            open: true,
          })),
      ]
        .map((o) => ({ ...o, from: Math.max(middle, o.from), to: Math.min(end, o.to) }))
        .filter((o) => o.to > o.from)
        .sort((a, b) => a.from - b.from);
    const add = (from: number, to: number, kind: ObjectWall['kind'], open: boolean) => {
      if (to - from < PX_PER_SQUARE * 0.05) {
        return;
      }
      const a = point(from);
      const b = point(to);
      result.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind, open });
    };
    let at = middle;
    for (const opening of openings) {
      add(at, opening.from, 'WALL', false);
      if (opening.kind) {
        add(Math.max(at, opening.from), opening.to, opening.kind, opening.open);
      }
      at = Math.max(at, opening.to);
    }
    add(at, end, 'WALL', false);
  }
  return result;
}

/** Starts a path along the rectangle from (u0, v0) to (u1, v1) in the house's coordinates. */
function box(house: House, u0: number, v0: number, u1: number, v1: number): void {
  tracePolygon(house.ctx, [house.at(u0, v0), house.at(u1, v0), house.at(u1, v1), house.at(u0, v1)]);
}

/** The house's soft shadow on the ground, falling to the bottom right; the roof or the inside is drawn over it. */
function shadow(house: House): void {
  const { ctx, w, h, margin } = house;
  withCastShadow(ctx, PX_PER_SQUARE * 0.12, () => {
    tracePolygon(ctx, [
      { x: margin, y: margin },
      { x: w - margin, y: margin },
      { x: w - margin, y: h - margin },
      { x: margin, y: h - margin },
    ]);
    ctx.fillStyle = house.walls.line;
    ctx.fill();
  });
}

/** Where the chimneys stand: first the two gable ends, then the middle of the back wall and of the front wall. */
function chimneySpots(
  house: House,
): { u: number; v: number; side: 'start' | 'end' | 'back' | 'front' }[] {
  const { length, breadth, margin } = house;
  const spots = [
    { u: margin, v: breadth / 2, side: 'start' as const },
    { u: length - margin, v: breadth / 2, side: 'end' as const },
    { u: length * 0.62, v: margin, side: 'back' as const },
    { u: length * 0.38, v: breadth - margin, side: 'front' as const },
  ];
  return spots.slice(0, house.chimneys);
}

/** The side of a chimney's stack, in pixels. */
function chimneySize(house: House): number {
  return Math.min(PX_PER_SQUARE * 0.45, house.breadth * 0.2);
}

/** Where a chimney stands out of the roof: over its wall, but within the eaves. */
function roofSpot(house: House, spot: { u: number; v: number }): Point {
  const s = chimneySize(house);
  const edge = house.margin * 0.6 + s * 0.7;
  return house.at(
    Math.min(Math.max(spot.u, edge), house.length - edge),
    Math.min(Math.max(spot.v, edge), house.breadth - edge),
  );
}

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

/** The gabled roof: two slopes meeting at the ridge, lit from the top left, in courses of thatch, shingles or tiles. */
function roof(house: House, snow: boolean): void {
  const { ctx, length, breadth, margin, roof: r, ink, seed } = house;
  const eave = margin * 0.6;
  const u0 = eave;
  const u1 = length - eave;
  const ridge = breadth / 2;
  const holes =
    house.condition === 'ruined'
      ? roofHoles(length, breadth, eave, seed + 101).map((hole) =>
          hole.map((p) => house.at(p.x, p.y)),
        )
      : [];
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
  for (const [v0, v1, light] of [
    [eave, ridge, 0.12],
    [ridge, breadth - eave, -0.12],
  ] as const) {
    box(house, u0, v0, u1, v1);
    ctx.fillStyle = shade(r.color, light);
    ctx.fill();
    courses(house, u0, u1, v0, v1, light);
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
  // The ridge, and the eaves inked.
  box(house, u0, ridge - PX_PER_SQUARE * 0.06, u1, ridge + PX_PER_SQUARE * 0.06);
  ctx.fillStyle = snow ? '#eef3f6' : shade(r.color, house.roofKind === 'thatch' ? 0.15 : -0.3);
  ctx.fill();
  ctx.strokeStyle = softInk(r.ink, 0.45);
  ctx.lineWidth = ink * 0.5;
  ctx.stroke();
  ctx.restore();
  box(house, u0, eave, u1, breadth - eave);
  ctx.strokeStyle = softInk(r.ink, 0.55);
  ctx.lineWidth = ink * 0.7;
  ctx.stroke();
  if (holes.length) {
    structure(house, holes, u0, u1, eave);
    for (const hole of holes) {
      raggedEdge(house, hole);
    }
  }
}

/**
 * Snow lying on the roof in patches with crisp edges: irregular drifts, each with a thin blue shadow along its lower
 * right edge, lying thicker where the noise is high and leaving the roof bare where it is low. The shaded slope's snow
 * is a little bluer.
 */
function snowCover(house: House, u0: number, u1: number, eave: number, ridge: number): void {
  const { ctx, length, breadth, rand, seed } = house;
  const v1 = breadth - eave;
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
    const shaded = v > ridge;
    drifts.push({
      // Every eighth point of the shore is smooth enough for a drift, and keeps big roofs quick to draw.
      outline: shore(u, v, rx, ry, seed + 31 + i++, rand, 0.7)
        .filter((_, k) => k % 8 === 0)
        .map((p) => (shaded ? clamp(p, ridge, v1) : clamp(p, eave, ridge))),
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
  // Snow along the ridge, where it lies thickest.
  for (const [from, to, color] of [
    [ridge - PX_PER_SQUARE * 0.22, ridge, '#f7fafc'],
    [ridge, ridge + PX_PER_SQUARE * 0.22, '#dfe8f0'],
  ] as const) {
    box(house, u0, from, u1, to);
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
): void {
  const { ctx, roof: r, rand, ink, seed, condition } = house;
  const thatch = house.roofKind === 'thatch';
  const base = PX_PER_SQUARE * (thatch ? 0.16 : 0.14);
  // The eaves are towards v0 on the back slope and towards v1 on the front one.
  const backSlope = v1 <= house.breadth / 2;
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

const WOOD = '#6b4a2c';
const WOOD_INK = '#2a1a0c';

/**
 * A beam from a to b, {@code width} wide, with its shadow, a lit edge and grain, and a splintered end where it broke.
 */
function beam(
  house: House,
  a: Point,
  b: Point,
  width: number,
  ends: { splinterA?: boolean; splinterB?: boolean } = {},
): void {
  const { ctx, rand, ink } = house;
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
  ctx.fillStyle = shade(WOOD, between(rand, -0.12, 0.1));
  ctx.fill();
  // The lit edge, towards the top left, and a line of grain.
  const lit = nx + ny < 0 ? 1 : -1;
  ctx.strokeStyle = rgba('#c9a27a', 0.5);
  ctx.lineWidth = ink * 0.5;
  ctx.beginPath();
  ctx.moveTo(a.x + nx * lit * 0.7, a.y + ny * lit * 0.7);
  ctx.lineTo(b.x + nx * lit * 0.7, b.y + ny * lit * 0.7);
  ctx.stroke();
  ctx.strokeStyle = rgba(WOOD_INK, 0.45);
  ctx.lineWidth = ink * 0.3;
  ctx.beginPath();
  ctx.moveTo(a.x - nx * lit * 0.2, a.y - ny * lit * 0.2);
  ctx.lineTo(b.x - nx * lit * 0.2, b.y - ny * lit * 0.2);
  ctx.stroke();
  tracePolygon(ctx, outline);
  ctx.strokeStyle = WOOD_INK;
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

/** Each chimney: a stack of stone or brick standing above the roof, with its dark flue. */
function chimneys(house: House, snow: boolean): void {
  const { ctx, rand, ink, walls } = house;
  const s = chimneySize(house);
  for (const spot of chimneySpots(house)) {
    const c = roofSpot(house, spot);
    // The stack casts its soft shadow down the roof.
    const tone = between(rand, -0.05, 0.05);
    withCastShadow(ctx, s * 0.35, () => {
      ctx.beginPath();
      ctx.rect(c.x - s / 2, c.y - s / 2, s, s);
      ctx.fillStyle = shade(walls.chimney, tone);
      ctx.fill();
    });
    ctx.beginPath();
    ctx.rect(c.x - s / 2, c.y - s / 2, s, s);
    ctx.strokeStyle = softInk(shade(walls.chimney, -0.65), 0.55);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
    // Courses of stone or brick.
    ctx.strokeStyle = rgba(shade(walls.chimney, -0.6), 0.6);
    ctx.lineWidth = ink * 0.35;
    for (let k = 1; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(c.x - s / 2, c.y - s / 2 + (s * k) / 3);
      ctx.lineTo(c.x + s / 2, c.y - s / 2 + (s * k) / 3);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.rect(c.x - s * 0.22, c.y - s * 0.22, s * 0.44, s * 0.44);
    ctx.fillStyle = house.condition === 'ruined' ? '#3a3632' : '#1a1512';
    ctx.fill();
    if (snow) {
      ctx.beginPath();
      ctx.rect(c.x - s / 2, c.y - s / 2, s, s * 0.22);
      ctx.fillStyle = rgba('#f4f8fb', 0.9);
      ctx.fill();
    }
  }
}

/** Puffs of smoke drifting up and to the right from each flue, thinning out. */
function smoke(house: House): void {
  const { ctx, w, h, rand } = house;
  for (const spot of chimneySpots(house)) {
    const c = roofSpot(house, spot);
    for (let k = 0; k < 4; k++) {
      const r = PX_PER_SQUARE * (0.12 + k * 0.05);
      const x = c.x + PX_PER_SQUARE * 0.22 * k;
      const y = c.y - PX_PER_SQUARE * 0.18 * k;
      // Only within the picture: a puff that would cross its edge is left out.
      if (x - r * 1.1 < 0 || y - r * 1.1 < 0 || x + r * 1.1 > w || y + r * 1.1 > h) {
        break;
      }
      traceLobed(ctx, cloud(x, y, r, wholeBetween(rand, 5, 7), 1, rand));
      ctx.fillStyle = rgba('#cfcbc4', 0.55 - k * 0.1);
      ctx.fill();
    }
  }
}

/** The inside: floor, walls with a door and windows, and a hearth under each chimney. */
/**
 * A closed plank door filling the opening from {@code u0} to {@code u1} of a wall running along u, whose thickness
 * spans {@code v0} to {@code v1}: a frame post at each end, the leaf in the middle of the wall's thickness with its
 * planks across it, and a latch on the inside.
 */
function closedDoor(house: House, u0: number, u1: number, v0: number, v1: number): void {
  const { ctx, ink } = house;
  const t = v1 - v0;
  const post = Math.min(PX_PER_SQUARE * 0.06, (u1 - u0) * 0.1);
  for (const [a, b] of [
    [u0, u0 + post],
    [u1 - post, u1],
  ]) {
    box(house, a, v0, b, v1);
    ctx.fillStyle = '#4a3220';
    ctx.fill();
    ctx.strokeStyle = '#2a1a0c';
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
  }
  const leaf0 = v0 + t * 0.2;
  const leaf1 = v1 - t * 0.2;
  box(house, u0 + post, leaf0, u1 - post, leaf1);
  ctx.fillStyle = '#6b4a2b';
  ctx.fill();
  ctx.strokeStyle = '#2a1a0c';
  ctx.lineWidth = ink * 0.6;
  ctx.stroke();
  // The planks' joints, across the leaf.
  ctx.strokeStyle = rgba('#2a1a0c', 0.6);
  ctx.lineWidth = ink * 0.4;
  const planks = 4;
  for (let i = 1; i < planks; i++) {
    const u = u0 + post + ((u1 - u0 - 2 * post) * i) / planks;
    const a = house.at(u, leaf0);
    const b = house.at(u, leaf1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // The latch, near the far end, on the side of the leaf facing the room.
  const latch = house.at(u1 - post - (u1 - u0) * 0.12, leaf0);
  ctx.beginPath();
  ctx.arc(latch.x, latch.y, Math.max(1.5, t * 0.12), 0, Math.PI * 2);
  ctx.fillStyle = '#2b2b2b';
  ctx.fill();
}

function interior(house: House): void {
  const { ctx, length, breadth, margin, walls, rand, ink, condition } = house;
  const t = walls.thickness * PX_PER_SQUARE;
  // The floor.
  ctx.save();
  box(house, margin, margin, length - margin, breadth - margin);
  ctx.clip();
  if (walls.floor === 'planks') {
    const plank = PX_PER_SQUARE * 0.2;
    for (let v = margin, i = 0; v < breadth - margin; v += plank, i++) {
      box(house, margin, v, length - margin, Math.min(v + plank, breadth - margin));
      ctx.fillStyle = shade('#9a7048', between(rand, -0.12, 0.06));
      ctx.fill();
      ctx.strokeStyle = rgba('#3a2614', 0.35);
      ctx.lineWidth = ink * 0.4;
      ctx.stroke();
      for (
        let u = margin + (i % 3) * PX_PER_SQUARE * 0.4;
        u < length - margin;
        u += PX_PER_SQUARE * 1.2
      ) {
        const a = house.at(u, v);
        const b = house.at(u, Math.min(v + plank, breadth - margin));
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  } else {
    const course = PX_PER_SQUARE * 0.4;
    for (let v = margin, i = 0; v < breadth - margin; v += course, i++) {
      for (let u = margin - (i % 2) * course * 0.5; u < length - margin;) {
        const step = course * between(rand, 0.8, 1.4);
        box(
          house,
          Math.max(u, margin),
          v,
          Math.min(u + step, length - margin),
          Math.min(v + course, breadth - margin),
        );
        ctx.fillStyle = shade('#b3ab9b', between(rand, -0.15, 0.08));
        ctx.fill();
        ctx.strokeStyle = rgba('#3f3c37', 0.45);
        ctx.lineWidth = ink * 0.45;
        ctx.stroke();
        u += step;
      }
    }
  }
  mottle(ctx, 0, 0, house.w, house.h, house.seed + 29, {
    scale: PX_PER_SQUARE * 0.5,
    light: 30,
    dark: 45,
  });
  ctx.restore();

  // A hearth inside each chimney's wall: a stone surround with a fire, or cold ashes in a ruin.
  for (const spot of chimneySpots(house)) {
    const inward = { start: [1, 0], end: [-1, 0], back: [0, 1], front: [0, -1] }[spot.side];
    const hu = spot.u + inward[0] * (t + PX_PER_SQUARE * 0.15);
    const hv = spot.v + inward[1] * (t + PX_PER_SQUARE * 0.15);
    const half = PX_PER_SQUARE * 0.3;
    const deep = PX_PER_SQUARE * 0.15;
    if (inward[0] !== 0) {
      box(house, hu - deep, hv - half, hu + deep, hv + half);
    } else {
      box(house, hu - half, hv - deep, hu + half, hv + deep);
    }
    ctx.fillStyle = '#6f6a62';
    ctx.fill();
    ctx.strokeStyle = softInk('#2f2c28', 0.55);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
    const fire = house.at(hu, hv);
    if (condition === 'ruined') {
      ctx.beginPath();
      ctx.arc(fire.x, fire.y, PX_PER_SQUARE * 0.1, 0, Math.PI * 2);
      ctx.fillStyle = '#4a4744';
      ctx.fill();
    } else {
      const glow = ctx.createRadialGradient(
        fire.x,
        fire.y,
        0,
        fire.x,
        fire.y,
        PX_PER_SQUARE * 0.35,
      );
      glow.addColorStop(0, 'rgba(255, 210, 100, 0.85)');
      glow.addColorStop(0.4, 'rgba(240, 120, 40, 0.5)');
      glow.addColorStop(1, 'rgba(240, 120, 40, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fire.x, fire.y, PX_PER_SQUARE * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The walls, with gaps for the door and windows and, in a ruin, where they have fallen.
  const { door, gaps, windows } = floorPlan(house);
  const wall = (side: Side) => {
    const along = side === 'back' || side === 'front';
    const span = along ? length : breadth;
    const cuts = gaps
      .filter((g) => g.side === side)
      .map((g) => [Math.max(margin, g.from), Math.min(span - margin, g.to)] as const)
      .sort((a, b) => a[0] - b[0]);
    let from = margin;
    const pieces: [number, number][] = [];
    for (const [a, b] of cuts) {
      if (a > from) {
        pieces.push([from, a]);
      }
      from = Math.max(from, b);
    }
    if (from < span - margin) {
      pieces.push([from, span - margin]);
    }
    for (const [a, b] of pieces) {
      if (side === 'back') {
        box(house, a, margin, b, margin + t);
      } else if (side === 'front') {
        box(house, a, breadth - margin - t, b, breadth - margin);
      } else if (side === 'start') {
        box(house, margin, a, margin + t, b);
      } else {
        box(house, length - margin - t, a, length - margin, b);
      }
      ctx.save();
      ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
      ctx.shadowBlur = PX_PER_SQUARE * 0.06;
      ctx.shadowOffsetX = PX_PER_SQUARE * 0.05;
      ctx.shadowOffsetY = PX_PER_SQUARE * 0.07;
      ctx.fillStyle = walls.color;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = softInk(walls.line, 0.65);
      ctx.lineWidth = ink * 0.6;
      ctx.stroke();
      // Joints between stones, or posts in a wooden or timber-framed wall, across it.
      const every = PX_PER_SQUARE * (walls.floor === 'flags' ? 0.35 : 0.9);
      ctx.lineWidth = ink * (walls.floor === 'flags' ? 0.5 : 1.2);
      for (let k = a + every; k < b - every * 0.3; k += every) {
        const across =
          side === 'back'
            ? [house.at(k, margin), house.at(k, margin + t)]
            : side === 'front'
              ? [house.at(k, breadth - margin - t), house.at(k, breadth - margin)]
              : side === 'start'
                ? [house.at(margin, k), house.at(margin + t, k)]
                : [house.at(length - margin - t, k), house.at(length - margin, k)];
        ctx.beginPath();
        ctx.moveTo(across[0].x, across[0].y);
        ctx.lineTo(across[1].x, across[1].y);
        ctx.stroke();
      }
    }
  };
  for (const side of ['back', 'front', 'start', 'end'] as const) {
    wall(side);
  }
  // Windows: light panes in the long walls.
  for (const window of windows) {
    const v = window.side === 'back' ? margin + t / 2 : breadth - margin - t / 2;
    box(house, window.u - WINDOW_HALF, v - t * 0.25, window.u + WINDOW_HALF, v + t * 0.25);
    ctx.fillStyle = condition === 'ruined' ? '#2a2724' : '#a8cde0';
    ctx.fill();
    ctx.strokeStyle = walls.line;
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
  }
  // The door, closed in its opening in the front wall, as the map's door starts (gone in a ruin).
  if (condition !== 'ruined') {
    closedDoor(house, door.u, door.u + door.width, breadth - margin - t, breadth - margin);
  }
  if (condition !== 'kept') {
    // Cracks across the floor, and, in a ruin, rubble and weeds.
    const middle = house.at(length / 2, breadth / 2);
    cracks(
      ctx,
      middle.x,
      middle.y,
      Math.min(length, breadth) * 0.35,
      rgba('#1a1612', 0.6),
      rand,
      ink,
      4,
    );
  }
  if (condition === 'ruined') {
    for (let i = 0, n = Math.round((length * breadth) / PX_PER_SQUARE ** 2) + 3; i < n; i++) {
      const u = between(rand, margin + t, length - margin - t);
      const v = between(rand, margin + t, breadth - margin - t);
      const p = house.at(u, v);
      const r = PX_PER_SQUARE * between(rand, 0.05, 0.12);
      tracePolygon(
        ctx,
        [0, 1, 2, 3, 4].map((k) => {
          const a = (k / 5) * Math.PI * 2 + rand();
          return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r * 0.8 };
        }),
      );
      ctx.fillStyle = rand() < 0.5 ? shade(walls.color, between(rand, -0.2, 0.1)) : '#5a3c22';
      ctx.fill();
      ctx.strokeStyle = walls.line;
      ctx.lineWidth = ink * 0.5;
      ctx.stroke();
    }
    ctx.strokeStyle = '#5f7d33';
    ctx.lineWidth = ink * 0.6;
    for (let i = 0; i < 6; i++) {
      const p = house.at(
        between(rand, margin + t, length - margin - t),
        between(rand, margin + t, breadth - margin - t),
      );
      for (let k = 0; k < 5; k++) {
        const a = rand() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(
          p.x + Math.cos(a) * PX_PER_SQUARE * 0.08,
          p.y + Math.sin(a) * PX_PER_SQUARE * 0.08,
        );
        ctx.stroke();
      }
    }
  }
}
