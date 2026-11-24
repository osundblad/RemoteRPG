import { between, random, Random, wholeBetween } from './noise';
import { shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import {
  drawPlank,
  fillWood,
  lightOn,
  placed,
  roundGradient,
  strokeBand,
  Wood,
  woodColor,
  wornWood,
} from './wood-pieces';

/**
 * Barrels seen from above, one or a few together: standing (the head of boards within the rim of stave ends, the belly
 * reaching out past it), on their sides, or broken (the staves fanned out, the hoops loose).
 */

export type BarrelState = 'standing' | 'side' | 'broken';
/** What a group is asked to be: all alike, or some of each. */
export type BarrelGroup = BarrelState | 'mixed';

export const BARREL_GROUPS: Record<BarrelGroup, { label: string }> = {
  standing: { label: 'Standing' },
  side: { label: 'On the side' },
  broken: { label: 'Broken' },
  mixed: { label: 'Mixed' },
};

/** What the hoops are made of. */
export const HOOPS: Record<string, { label: string; color: string }> = {
  iron: { label: 'Iron', color: '#4b4d51' },
  brass: { label: 'Brass', color: '#a98b3f' },
  willow: { label: 'Willow', color: '#7a5c36' },
};

export const MAX_BARRELS = 6;
/** The room round a group for its shadow, as a share of how wide a barrel is. */
const BARREL_MARGIN = 0.18;
/** A lying barrel's length, as a share of how wide it is. */
export const BARREL_LENGTH = 1.25;
/** How far each reaches from its middle, as a share of how wide a barrel is. */
export const BARREL_REACH: Record<BarrelState, number> = {
  standing: 0.5,
  side: 0.78,
  broken: 0.86,
};

/** A barrel of a group: where its middle is, in pixels, and which way it lies. */
export interface PlacedBarrel {
  x: number;
  y: number;
  turn: number;
  state: BarrelState;
  seed: number;
}

/** How many barrels lie in each row, for a group of as many. */
const ROWS: readonly (readonly number[])[] = [[1], [2], [2, 1], [2, 2], [3, 2], [3, 3]];

/** The room a barrel of a group has, across and down, as shares of how wide it is. */
function cellOf(group: BarrelGroup, count: number): { w: number; h: number } {
  if (group === 'standing') {
    return { w: 1.04, h: 1.04 };
  }
  if (group === 'side' && count > 1) {
    return { w: 1.12, h: 1.36 };
  }
  if (group === 'mixed' && count > 1) {
    // Wide enough for a row of fallen ones, high enough for a broken one over a fallen one.
    return { w: BARREL_REACH.side * 2 + 0.02, h: BARREL_REACH.side + BARREL_REACH.broken + 0.02 };
  }
  const reach = group === 'broken' ? BARREL_REACH.broken : BARREL_REACH.side;
  // A broken one alone, or a mixed one which may be broken, reaches furthest.
  const widest = group === 'mixed' ? BARREL_REACH.broken : reach;
  return { w: widest * 2, h: widest * 2 };
}

/** How large a group is, in barrels' widths: from how many there are and how they lie, whatever the design. */
export function barrelsSize(group: BarrelGroup, count: number): { w: number; h: number } {
  const rows = ROWS[count - 1];
  const cell = cellOf(group, count);
  // Room for a broken one among them, wherever it lies.
  const least = group === 'mixed' ? BARREL_REACH.broken * 2 : 0;
  return {
    w: Math.max(Math.max(...rows) * cell.w, least) + BARREL_MARGIN,
    h: Math.max(rows.length * cell.h, least) + BARREL_MARGIN,
  };
}

/**
 * The states of a group's barrels: alike, or mixed: at least half of them standing, the others on their sides, one of
 * them broken now and then.
 */
export function barrelStates(group: BarrelGroup, count: number, rand: Random): BarrelState[] {
  if (group !== 'mixed') {
    return Array.from({ length: count }, () => group);
  }
  const fallen =
    count === 1 ? wholeBetween(rand, 0, 1) : wholeBetween(rand, 1, Math.floor(count / 2));
  const states = Array.from({ length: count }, (_, i): BarrelState =>
    i < fallen ? 'side' : 'standing',
  );
  if (fallen > 0 && rand() < 0.4) {
    states[0] = 'broken';
  }
  // In any order.
  for (let i = count - 1; i > 0; i--) {
    const j = wholeBetween(rand, 0, i);
    [states[i], states[j]] = [states[j], states[i]];
  }
  return states;
}

/** Where a group's barrels lie, {@code d} pixels wide each, none over another and all within its size. */
export function barrelLayout(
  group: BarrelGroup,
  count: number,
  d: number,
  seed: number,
): PlacedBarrel[] {
  const rand = random(seed ^ 0x1b873593);
  const size = barrelsSize(group, count);
  const cell = cellOf(group, count);
  const rows = ROWS[count - 1];
  const states = barrelStates(group, count, rand);
  const barrels: PlacedBarrel[] = [];
  rows.forEach((inRow, row) => {
    for (let i = 0; i < inRow; i++) {
      const state = states[barrels.length];
      const stray = group === 'mixed' ? 0.25 : 0;
      barrels.push({
        x: (size.w / 2 + (i - (inRow - 1) / 2) * cell.w + between(rand, -stray, stray)) * d,
        y: (size.h / 2 + (row - (rows.length - 1) / 2) * cell.h + between(rand, -stray, stray)) * d,
        // Beside each other they lie much the same way; alone, or among others, any way.
        turn:
          group === 'side' && count > 1
            ? Math.PI / 2 + between(rand, -0.1, 0.1) + (rand() < 0.5 ? Math.PI : 0)
            : rand() * Math.PI * 2,
        state,
        seed: Math.floor(rand() * 2 ** 31),
      });
    }
  });
  return group === 'mixed' ? apart(barrels, size.w * d, size.h * d, d) : barrels;
}

/** The barrels pushed away from each other until none lies over another, within the group's picture. */
function apart(barrels: PlacedBarrel[], W: number, H: number, d: number): PlacedBarrel[] {
  const moved = barrels.map((b) => ({ ...b }));
  const reach = (b: PlacedBarrel) => BARREL_REACH[b.state] * d;
  const margin = (BARREL_MARGIN / 2) * d;
  for (let round = 0; round < 200; round++) {
    for (let i = 0; i < moved.length; i++) {
      for (let j = i + 1; j < moved.length; j++) {
        const [a, b] = [moved[i], moved[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const push = (reach(a) + reach(b) - distance) / 2;
        if (push > 0) {
          a.x -= (dx / distance) * push;
          a.y -= (dy / distance) * push;
          b.x += (dx / distance) * push;
          b.y += (dy / distance) * push;
        }
      }
    }
    for (const b of moved) {
      const r = reach(b) + margin;
      b.x = Math.max(r, Math.min(W - r, b.x));
      b.y = Math.max(r, Math.min(H - r, b.y));
    }
  }
  return moved;
}

/** Draws a group of barrels, {@code d} pixels wide each. */
export function drawBarrels(
  ctx: CanvasRenderingContext2D,
  barrels: readonly PlacedBarrel[],
  d: number,
  wood: Wood,
  hoop: string,
): void {
  for (const barrel of barrels) {
    const own = { ...wornWood(wood), seed: barrel.seed };
    if (barrel.state === 'standing') {
      drawStanding(ctx, barrel, d, own, hoop);
    } else if (barrel.state === 'side') {
      drawLying(ctx, barrel, d, own, hoop);
    } else {
      drawBroken(ctx, barrel, d, own, hoop);
    }
  }
}

const circle = (ctx: CanvasRenderingContext2D, r: number) => {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
};

/** The light over a disc or a ball of radius {@code r}, from the picture's top left. */
function discLight(ctx: CanvasRenderingContext2D, r: number, strength: number): CanvasGradient {
  const light = ctx.createLinearGradient(-r * 0.6, -r * 0.8, r * 0.6, r * 0.8);
  light.addColorStop(0, `rgba(255, 250, 235, ${strength})`);
  light.addColorStop(0.5, 'rgba(255, 250, 235, 0)');
  light.addColorStop(1, `rgba(12, 8, 4, ${strength * 1.6})`);
  return light;
}

/** A barrel's head: boards side by side within a circle, the canvas turned as they lie. */
function drawHead(ctx: CanvasRenderingContext2D, r: number, wood: Wood): void {
  fillWood(ctx, () => circle(ctx, r), wood, r * 2, r * 2);
  ctx.strokeStyle = softInk(shade(woodColor(wood), -0.65), 0.7);
  ctx.lineWidth = Math.max(0.8, r * 0.035);
  const boards = 5;
  for (let i = 1; i < boards; i++) {
    const y = -r + (i / boards) * 2 * r;
    const x = Math.sqrt(r * r - y * y);
    ctx.beginPath();
    ctx.moveTo(-x, y);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
}

function drawStanding(
  ctx: CanvasRenderingContext2D,
  barrel: PlacedBarrel,
  d: number,
  wood: Wood,
  hoop: string,
): void {
  const r = d * 0.5;
  const rim = d * 0.415;
  const head = d * 0.355;
  const ink = softInk(shade(woodColor(wood), -0.65), 0.6);
  placed(ctx, barrel.x, barrel.y, 0, () => {
    withCastShadow(ctx, d * 0.07, () => {
      circle(ctx, r - d * 0.01);
      ctx.fillStyle = shade(woodColor(wood), -0.35);
      ctx.fill();
    });
    // The belly, falling away from the rim, its staves running outwards and a hoop round it.
    placed(ctx, 0, 0, barrel.turn, () => {
      fillWood(
        ctx,
        () => circle(ctx, r - d * 0.01),
        { ...wood, color: shade(wood.color, -0.12) },
        d,
        d,
      );
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.7, d * 0.012);
      const staves = 18;
      for (let i = 0; i < staves; i++) {
        const a = (i / staves) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rim, Math.sin(a) * rim);
        ctx.lineTo(Math.cos(a) * (r - d * 0.015), Math.sin(a) * (r - d * 0.015));
        ctx.stroke();
      }
    });
    strokeBand(ctx, () => circle(ctx, d * 0.462), d * 0.03, hoop);
    circle(ctx, r - d * 0.01);
    ctx.fillStyle = discLight(ctx, r, 0.28);
    ctx.fill();
    // The rim: the staves' ends, and the hoop round them.
    placed(ctx, 0, 0, barrel.turn, () => {
      fillWood(
        ctx,
        () => circle(ctx, rim),
        { ...wood, color: shade(wood.color, 0.12) },
        rim * 2,
        rim * 2,
      );
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.6, d * 0.01);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * head, Math.sin(a) * head);
        ctx.lineTo(Math.cos(a) * rim, Math.sin(a) * rim);
        ctx.stroke();
      }
    });
    strokeBand(ctx, () => circle(ctx, rim), d * 0.032, hoop);
    // The head, sunk within the rim, which shades it on the side to the light.
    placed(ctx, 0, 0, barrel.turn, () => drawHead(ctx, head, { ...wood, seed: wood.seed + 1 }));
    const sunk = ctx.createRadialGradient(d * 0.05, d * 0.065, head * 0.72, 0, 0, head);
    sunk.addColorStop(0, 'rgba(12, 8, 4, 0)');
    sunk.addColorStop(1, 'rgba(12, 8, 4, 0.5)');
    circle(ctx, head);
    ctx.fillStyle = sunk;
    ctx.fill();
    circle(ctx, head);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.8, d * 0.014);
    ctx.stroke();
  });
}

function drawLying(
  ctx: CanvasRenderingContext2D,
  barrel: PlacedBarrel,
  d: number,
  wood: Wood,
  hoop: string,
): void {
  const x = (d * BARREL_LENGTH) / 2;
  const end = d * 0.39;
  // The sides bow out to the belly: half the curve's control point is where it goes.
  const belly = d * 0.49;
  const control = 2 * belly - end;
  const halfAt = (t: number) => end + (belly - end) * (1 - t * t);
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(-x, -end);
    ctx.quadraticCurveTo(0, -control, x, -end);
    ctx.lineTo(x, end);
    ctx.quadraticCurveTo(0, control, -x, end);
    ctx.closePath();
  };
  const light = lightOn(barrel.turn);
  placed(ctx, barrel.x, barrel.y, barrel.turn, () => {
    withCastShadow(ctx, d * 0.07, () => {
      trace();
      ctx.fillStyle = woodColor(wood);
      ctx.fill();
    });
    fillWood(ctx, trace, wood, x * 2, d);
    // Staves, closer together towards the sides as they go round.
    ctx.strokeStyle = softInk(shade(woodColor(wood), -0.65), 0.6);
    ctx.lineWidth = Math.max(0.7, d * 0.012);
    for (let i = -4; i <= 4; i++) {
      const s = Math.sin((i / 5) * (Math.PI / 2));
      ctx.beginPath();
      ctx.moveTo(-x, s * end);
      ctx.quadraticCurveTo(0, s * control, x, s * end);
      ctx.stroke();
    }
    for (const t of [-0.93, -0.66, -0.3, 0.3, 0.66, 0.93]) {
      const h = halfAt(t) - d * 0.006;
      // Seen from above a hoop is a line across, bowed a little outwards as it goes over.
      strokeBand(
        ctx,
        () => {
          ctx.beginPath();
          ctx.moveTo(t * x, -h);
          ctx.quadraticCurveTo(t * x + Math.sign(t) * d * 0.012, 0, t * x, h);
        },
        d * 0.045,
        hoop,
      );
    }
    // The bung, off the middle.
    const bung = between(random(wood.seed ^ 0x7f4a7c15), -0.14, 0.14) * d;
    ctx.beginPath();
    ctx.arc(0, bung, d * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = shade(woodColor(wood), -0.65);
    ctx.fill();
    trace();
    ctx.fillStyle = roundGradient(ctx, d, light);
    ctx.fill();
    trace();
    ctx.strokeStyle = softInk(shade(woodColor(wood), -0.7), 0.6);
    ctx.lineWidth = Math.max(0.8, d * 0.014);
    ctx.stroke();
  });
}

function drawBroken(
  ctx: CanvasRenderingContext2D,
  barrel: PlacedBarrel,
  d: number,
  wood: Wood,
  hoop: string,
): void {
  const rand = random(wood.seed ^ 0x2545f491);
  const reach = d * (BARREL_REACH.broken - 0.06);
  // Staves fallen outwards, some snapped, the last ones over the first.
  const staves = Array.from({ length: 11 }, (_, i) => {
    const angle = barrel.turn + (i / 11) * Math.PI * 2 + between(rand, -0.4, 0.4);
    const length = d * (rand() < 0.45 ? between(rand, 0.3, 0.45) : between(rand, 0.5, 0.72));
    const out = Math.min(reach - length / 2, d * between(rand, 0.14, 0.5));
    return { angle, length, out, askew: between(rand, -1.1, 1.1), at: rand() };
  }).sort((a, b) => a.at - b.at);
  const drawHoop = (r: number, squash: number) => {
    const x = between(rand, -0.16, 0.16) * d;
    const y = between(rand, -0.16, 0.16) * d;
    const turn = rand() * Math.PI;
    withCastShadow(ctx, d * 0.03, () =>
      strokeBand(
        ctx,
        () => {
          ctx.beginPath();
          ctx.ellipse(barrel.x + x, barrel.y + y, r, r * squash, turn, 0, Math.PI * 2);
        },
        d * 0.035,
        hoop,
      ),
    );
  };
  drawHoop(d * 0.42, 0.92);
  const drawStave = ({ angle, length, out, askew }: (typeof staves)[number], i: number) =>
    drawPlank(
      ctx,
      barrel.x + Math.cos(angle) * out,
      barrel.y + Math.sin(angle) * out,
      angle + askew * (1 - length / d),
      { length, width: d * 0.145, splintered: length < d * 0.46 ? 'both' : 'one' },
      { ...wood, seed: wood.seed + i * 101 },
    );
  staves.slice(0, 7).forEach(drawStave);
  // A part of the head, broken across its boards.
  const r = d * 0.34;
  placed(
    ctx,
    barrel.x + between(rand, -0.1, 0.1) * d,
    barrel.y + between(rand, -0.1, 0.1) * d,
    rand() * Math.PI * 2,
    () => {
      const points = Array.from({ length: 13 }, (_, i) => {
        const a = Math.PI * (0.02 + (i / 12) * 0.96);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      });
      for (let i = 1; i < 6; i++) {
        points.push({ x: -r + (i / 6) * 2 * r, y: between(rand, -0.25, 0.2) * r });
      }
      const trace = () => {
        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      };
      withCastShadow(ctx, d * 0.04, () => {
        trace();
        ctx.fillStyle = woodColor(wood);
        ctx.fill();
      });
      fillWood(ctx, trace, { ...wood, seed: wood.seed + 7 }, r * 2, r * 2, 'y');
      ctx.save();
      trace();
      ctx.clip();
      ctx.strokeStyle = softInk(shade(woodColor(wood), -0.65), 0.7);
      ctx.lineWidth = Math.max(0.8, d * 0.012);
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-r + (i / 5) * 2 * r, -r);
        ctx.lineTo(-r + (i / 5) * 2 * r, r);
        ctx.stroke();
      }
      ctx.restore();
      trace();
      ctx.strokeStyle = softInk(shade(woodColor(wood), -0.65), 0.6);
      ctx.stroke();
    },
  );
  staves.slice(7).forEach((s, i) => drawStave(s, i + 7));
  drawHoop(d * 0.36, between(rand, 0.6, 0.8));
}
