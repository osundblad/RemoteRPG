import { between, random, Random, wholeBetween } from './noise';
import { ObjectWall, PX_PER_SQUARE, rgba, shade } from './object-generator';
import { mottle, softInk, withCastShadow } from './realism';
import { closedDoor, flagFloor, hearth, plankFloor, rubble, weeds } from './building-parts';
import { cloud, Point, traceLobed, tracePolygon } from './shapes';
import { cracks } from './statues';
import type { Roof, Walls } from './buildings';
import type { RoofShape } from './designed-roof';

/**
 * The generated house of buildings.ts, but its roof (generated-roof.ts): its floor plan (the door, the windows and a
 * ruin's fallen stretches of wall), its map walls, its shadow, the chimneys and their smoke, and the inside without
 * the roof.
 */

/** A house as it is: its size, walls, roof and condition. */
export interface HouseShape {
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
  roofShape: RoofShape;
  condition: string;
  chimneys: number;
  seed: number;
  ink: number;
}

/** A house to draw: its shape, the canvas, and the random numbers its looks are drawn with. */
export interface House extends HouseShape {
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
export function floorPlan(house: HouseShape): FloorPlan {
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
export function mapWalls(house: HouseShape, plan: FloorPlan): ObjectWall[] {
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
export function box(house: House, u0: number, v0: number, u1: number, v1: number): void {
  tracePolygon(house.ctx, [house.at(u0, v0), house.at(u1, v0), house.at(u1, v1), house.at(u0, v1)]);
}

/** The house's soft shadow on the ground, falling to the bottom right; the roof or the inside is drawn over it. */
export function shadow(house: House): void {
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
export function chimneySpots(
  house: HouseShape,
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

/** Each chimney: a stack of stone or brick standing above the roof, with its dark flue. */
export function chimneys(house: House, snow: boolean): void {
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
export function smoke(house: House): void {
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
export function interior(house: House): void {
  const { ctx, length, breadth, margin, walls, rand, ink, condition } = house;
  const t = walls.thickness * PX_PER_SQUARE;
  // The floor.
  ctx.save();
  box(house, margin, margin, length - margin, breadth - margin);
  ctx.clip();
  const floor = walls.floor === 'planks' ? plankFloor : flagFloor;
  floor(ctx, house.at, margin, margin, length - margin, breadth - margin, rand, ink);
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
    hearth(ctx, house.at, hu, hv, inward[0] === 0, condition === 'ruined', ink);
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
    closedDoor(
      ctx,
      house.at,
      ink,
      door.u,
      door.u + door.width,
      breadth - margin - t,
      breadth - margin,
    );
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
      rubble(ctx, house.at(u, v), rand, walls.color, walls.line, ink);
    }
    for (let i = 0; i < 6; i++) {
      const p = house.at(
        between(rand, margin + t, length - margin - t),
        between(rand, margin + t, breadth - margin - t),
      );
      weeds(ctx, p, rand, ink);
    }
  }
}
