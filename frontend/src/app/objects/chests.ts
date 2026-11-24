import { drawCarpet } from './carpets';
import { between, random, Random, wholeBetween } from './noise';
import { rgba, shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { Point } from './shapes';
import {
  drawPlank,
  fillWood,
  lightOn,
  placed,
  roundGradient,
  strokeBand,
  Wood,
  woodColor,
} from './wood-pieces';

/**
 * Chests seen from above: closed (the lid with its fittings), open (the lid standing back behind the box, its contents
 * in it) or broken (the lid off and askew, boards split, its contents spilling out).
 */

export type ChestState = 'closed' | 'open' | 'broken';

export const CHEST_STATES: Record<ChestState, { label: string; name: string }> = {
  closed: { label: 'Closed', name: 'Chest' },
  open: { label: 'Open', name: 'Open chest' },
  broken: { label: 'Broken', name: 'Broken chest' },
};

/** The metal of a chest's bands, corners and lock; null for none. */
export const FITTINGS: Record<string, { label: string; color: string | null }> = {
  iron: { label: 'Iron', color: '#4b4d51' },
  brass: { label: 'Brass', color: '#a98b3f' },
  none: { label: 'None', color: null },
};

export type Contents = 'empty' | 'treasure' | 'cloth' | 'odds';

/** What may be in an open chest, in the order it is offered. */
export const CONTENTS: Record<Contents, { label: string }> = {
  empty: { label: 'Empty' },
  treasure: { label: 'Coins and treasure' },
  cloth: { label: 'Cloth' },
  odds: { label: 'Odds and ends' },
};

/** What is in the chest: as chosen, or (any other choice) as comes with the design. */
export function contentsOf(chosen: string, seed: number): Contents {
  const all = Object.keys(CONTENTS) as Contents[];
  return (
    all.find((c) => c === chosen) ?? all[wholeBetween(random(seed ^ 0x6b43a9b5), 0, all.length - 1)]
  );
}

/** A chest as drawn: its box {@code width} × {@code depth} pixels. */
export interface Chest {
  state: ChestState;
  width: number;
  depth: number;
  domed: boolean;
  wood: Wood;
  fittings: string | null;
  lock: boolean;
  contents: Contents;
  seed: number;
}

/** A box within the picture. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How large a chest's picture is, as shares of its box's width and depth, and where the box lies in it. */
const ROOM: Record<ChestState, { w: number; h: number; x: number; y: number }> = {
  closed: { w: 1.12, h: 1.24, x: 0.04, y: 0.06 },
  open: { w: 1.12, h: 1.8, x: 0.04, y: 0.6 },
  broken: { w: 1.5, h: 2.3, x: 0.22, y: 0.62 },
};

/** A chest's picture's size for a box of {@code width} × {@code depth}, in the same units. */
export function chestSize(
  state: ChestState,
  width: number,
  depth: number,
): { w: number; h: number } {
  return { w: width * ROOM[state].w, h: depth * ROOM[state].h };
}

/** What its fittings and contents are sized by: its depth, less for one much deeper than it is wide. */
const unitOf = (c: Chest) => Math.min(c.depth, c.width * 0.7);

/** How far something {@code length} long may be turned to reach no more than {@code room} to the side by it. */
const turnWithin = (turn: number, length: number, room: number) => {
  const most = Math.asin(Math.min(1, room / length));
  return Math.max(-most, Math.min(most, turn));
};

/** Where the chest's box lies in its picture. */
export function chestBox(c: Pick<Chest, 'state' | 'width' | 'depth'>): Box {
  const room = ROOM[c.state];
  return { x: c.width * room.x, y: c.depth * room.y, w: c.width, h: c.depth };
}

const rounded = (ctx: CanvasRenderingContext2D, { x, y, w, h }: Box, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};
const inset = ({ x, y, w, h }: Box, by: number): Box => ({
  x: x + by,
  y: y + by,
  w: w - 2 * by,
  h: h - 2 * by,
});

/** How much darker the most worn chest's wood and paint are. */
const WORN_DARKER = 0.3;

/** A chest's wood as it shows: darker the more worn, its paint too, and grimy. */
export function wornWood(wood: Wood): Wood {
  const darker = (color: string) => shade(color, -WORN_DARKER * wood.wear);
  return {
    ...wood,
    color: darker(wood.color),
    paint: wood.paint && darker(wood.paint),
    grimy: true,
  };
}

/** Draws the chest. */
export function drawChest(ctx: CanvasRenderingContext2D, chest: Chest): void {
  const c = { ...chest, wood: wornWood(chest.wood) };
  const box = chestBox(c);
  if (c.state === 'closed') {
    drawLid(ctx, box, 0, c);
  } else if (c.state === 'open') {
    drawOpenLid(ctx, { x: box.x, y: box.y - box.h * 0.52, w: box.w, h: box.h * 0.54 }, c);
    drawBox(ctx, box, c);
  } else {
    drawBroken(ctx, box, c);
  }
}

/** Wood filling a box, with the seams of its boards along x. */
function boards(
  ctx: CanvasRenderingContext2D,
  box: Box,
  r: number,
  wood: Wood,
  count: number,
): void {
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  fillWood(ctx, () => rounded(ctx, box, r), wood, box.w, box.h, 'x', middle);
  ctx.strokeStyle = softInk(shade(woodColor(wood), -0.65), 0.65);
  ctx.lineWidth = Math.max(0.8, box.h * 0.016);
  for (let i = 1; i < count; i++) {
    const y = box.y + (i / count) * box.h;
    ctx.beginPath();
    ctx.moveTo(box.x + r * 0.3, y);
    ctx.lineTo(box.x + box.w - r * 0.3, y);
    ctx.stroke();
  }
}

/** The lid lying closed, or fallen off: its box about (0, 0) once turned. */
function drawLid(
  ctx: CanvasRenderingContext2D,
  at: Box,
  turn: number,
  c: Chest,
  missing = false,
): void {
  const r = at.h * 0.05;
  const box: Box = { x: -at.w / 2, y: -at.h / 2, w: at.w, h: at.h };
  const ink = softInk(shade(woodColor(c.wood), -0.65), 0.65);
  const rand = random(c.seed ^ 0x19a5c3d7);
  // A broken lid has a corner split off along the grain.
  const split = { x: box.x + box.w * between(rand, 0.55, 0.72), y: box.y + box.h * 0.75 };
  const trace = () => {
    if (!missing) {
      rounded(ctx, box, r);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(box.x, box.y);
    ctx.lineTo(box.x + box.w, box.y);
    ctx.lineTo(box.x + box.w, split.y - box.h * 0.04);
    for (let i = 1; i <= 5; i++) {
      ctx.lineTo(
        box.x + box.w + ((split.x - box.x - box.w) * i) / 5,
        split.y + (i % 2 ? 0.05 : -0.03) * box.h,
      );
    }
    ctx.lineTo(split.x - box.w * 0.03, box.y + box.h);
    ctx.lineTo(box.x, box.y + box.h);
    ctx.closePath();
  };
  placed(ctx, at.x + at.w / 2, at.y + at.h / 2, turn, () => {
    withCastShadow(ctx, at.h * 0.08, () => {
      trace();
      ctx.fillStyle = woodColor(c.wood);
      ctx.fill();
    });
    ctx.save();
    trace();
    ctx.clip();
    // As many boards as come with the design.
    boards(ctx, box, r, c.wood, wholeBetween(rand, 3, 5) + (c.domed ? 2 : 0));
    if (c.domed) {
      ctx.fillStyle = roundGradient(ctx, at.h, lightOn(turn), 0.95);
    } else {
      const light = lightOn(turn);
      const flat = ctx.createLinearGradient(
        light.x * at.w * 0.5,
        light.y * at.h * 0.5,
        -light.x * at.w * 0.5,
        -light.y * at.h * 0.5,
      );
      flat.addColorStop(0, 'rgba(255, 250, 235, 0.18)');
      flat.addColorStop(1, 'rgba(12, 8, 4, 0.2)');
      ctx.fillStyle = flat;
    }
    ctx.fillRect(box.x, box.y, box.w, box.h);
    if (c.fittings) {
      drawBands(ctx, box, c.fittings, unitOf(c), between(rand, 0.13, 0.27));
    }
    ctx.restore();
    if (!c.domed && !missing) {
      // The lid's edge, a little inside its rim.
      rounded(ctx, inset(box, at.h * 0.045), r);
      ctx.strokeStyle = 'rgba(20, 12, 6, 0.25)';
      ctx.lineWidth = Math.max(0.8, at.h * 0.014);
      ctx.stroke();
    }
    trace();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1, at.h * 0.022);
    ctx.stroke();
    if (c.lock) {
      drawLock(ctx, 0, box.y + box.h, unitOf(c), c.fittings ?? '#4b4d51');
    }
  });
}

/** Two bands over the box, studded, {@code at} (a share of its width) from its ends, and a plate over each corner. */
function drawBands(
  ctx: CanvasRenderingContext2D,
  box: Box,
  color: string,
  unit: number,
  at: number,
): void {
  const width = unit * 0.085;
  for (const t of [at, 1 - at]) {
    const x = box.x + t * box.w;
    strokeBand(
      ctx,
      () => {
        ctx.beginPath();
        ctx.moveTo(x, box.y);
        ctx.lineTo(x, box.y + box.h);
      },
      width,
      color,
    );
    for (const s of [0.1, 0.36, 0.64, 0.9]) {
      drawStud(ctx, x, box.y + s * box.h, width * 0.26, color);
    }
  }
  for (const side of [0, 1]) {
    for (const end of [0, 1]) {
      // A plate over each corner.
      const x = box.x + side * box.w;
      const y = box.y + end * box.h;
      const dx = (side ? -1 : 1) * unit * 0.17;
      const dy = (end ? -1 : 1) * unit * 0.17;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y);
      ctx.lineTo(x, y + dy);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = rgba(shade(color, -0.6), 0.7);
      ctx.lineWidth = Math.max(0.7, box.h * 0.012);
      ctx.stroke();
      drawStud(ctx, x + dx * 0.3, y + dy * 0.3, width * 0.22, color);
    }
  }
}

function drawStud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = shade(color, -0.35);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = shade(color, 0.35);
  ctx.fill();
}

/** A lock plate over the box's front edge, its hasp on the lid. */
function drawLock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  color: string,
): void {
  const w = h * 0.17;
  withCastShadow(ctx, h * 0.03, () => {
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h * 0.16, w, h * 0.2, w * 0.2);
    ctx.fillStyle = color;
    ctx.fill();
  });
  ctx.strokeStyle = rgba(shade(color, -0.65), 0.8);
  ctx.lineWidth = Math.max(0.7, h * 0.014);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - h * 0.07, w * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = shade(color, -0.75);
  ctx.fill();
}

/** The lid standing open behind the box, its inside to us: boards in the shade, its rim round it. */
function drawOpenLid(ctx: CanvasRenderingContext2D, box: Box, c: Chest): void {
  const r = box.h * 0.1;
  withCastShadow(ctx, box.h * 0.1, () => {
    rounded(ctx, box, r);
    ctx.fillStyle = woodColor(c.wood);
    ctx.fill();
  });
  boards(ctx, box, r, c.wood, 1);
  const within = inset(box, box.h * 0.1);
  // Bare wood inside, whatever the paint outside.
  boards(
    ctx,
    within,
    r * 0.6,
    { ...c.wood, paint: null, color: shade(c.wood.color, -0.15) },
    c.domed ? 4 : 3,
  );
  const hollow = ctx.createLinearGradient(0, within.y, 0, within.y + within.h);
  hollow.addColorStop(0, `rgba(12, 8, 4, ${c.domed ? 0.5 : 0.28})`);
  hollow.addColorStop(0.55, 'rgba(12, 8, 4, 0.12)');
  hollow.addColorStop(1, `rgba(12, 8, 4, ${c.domed ? 0.4 : 0.3})`);
  rounded(ctx, within, r * 0.6);
  ctx.fillStyle = hollow;
  ctx.fill();
  for (const edge of [box, within]) {
    rounded(ctx, edge, r);
    ctx.strokeStyle = softInk(shade(woodColor(c.wood), -0.65), 0.6);
    ctx.lineWidth = Math.max(0.9, c.depth * 0.018);
    ctx.stroke();
  }
  if (c.fittings) {
    for (const t of [0.2, 0.8]) {
      // The hinges, from the lid to the box.
      const x = box.x + t * box.w;
      const color = c.fittings;
      strokeBand(
        ctx,
        () => {
          ctx.beginPath();
          ctx.moveTo(x, box.y + box.h * 0.5);
          ctx.lineTo(x, box.y + box.h);
        },
        c.depth * 0.07,
        color,
      );
    }
  }
}

/** The box, open: its walls' edges round the inside, dark towards the light's side, and what is in it. */
function drawBox(ctx: CanvasRenderingContext2D, box: Box, c: Chest, broken = false): void {
  const r = box.h * 0.04;
  const wall = unitOf(c) * 0.085;
  withCastShadow(ctx, box.h * 0.08, () => {
    rounded(ctx, box, r);
    ctx.fillStyle = woodColor(c.wood);
    ctx.fill();
  });
  boards(ctx, box, r, c.wood, 1);
  const within = inset(box, wall);
  const ink = softInk(shade(woodColor(c.wood), -0.65), 0.65);
  ctx.save();
  rounded(ctx, within, r * 0.5);
  ctx.clip();
  boards(ctx, within, 0, { ...c.wood, paint: null, color: shade(c.wood.color, -0.5) }, 3);
  // The far walls' shadows over the floor: from the left and the back, where the light comes from.
  for (const [x1, y1] of [
    [within.x + within.h * 0.45, within.y],
    [within.x, within.y + within.h * 0.6],
  ]) {
    const shadow = ctx.createLinearGradient(within.x, within.y, x1, y1);
    shadow.addColorStop(0, 'rgba(8, 5, 2, 0.6)');
    shadow.addColorStop(1, 'rgba(8, 5, 2, 0)');
    ctx.fillStyle = shadow;
    ctx.fillRect(within.x, within.y, within.w, within.h);
  }
  drawContents(ctx, within, c, random(c.seed ^ 0x4f1bbcdc));
  // The rim shades what lies against it.
  const rim = ctx.createLinearGradient(within.x, within.y, within.x, within.y + within.h * 0.28);
  rim.addColorStop(0, 'rgba(8, 5, 2, 0.5)');
  rim.addColorStop(1, 'rgba(8, 5, 2, 0)');
  ctx.fillStyle = rim;
  ctx.fillRect(within.x, within.y, within.w, within.h);
  const left = ctx.createLinearGradient(within.x, within.y, within.x + within.h * 0.22, within.y);
  left.addColorStop(0, 'rgba(8, 5, 2, 0.45)');
  left.addColorStop(1, 'rgba(8, 5, 2, 0)');
  ctx.fillStyle = left;
  ctx.fillRect(within.x, within.y, within.w, within.h);
  ctx.restore();
  for (const edge of [box, within]) {
    rounded(ctx, edge, r);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.9, box.h * 0.02);
    ctx.stroke();
  }
  if (c.fittings) {
    for (const [x, y] of [
      [box.x, box.y],
      [box.x + box.w, box.y],
      [box.x, box.y + box.h],
      [box.x + box.w, box.y + box.h],
    ]) {
      // Plates round the corners of the walls.
      const sx = x === box.x ? 1 : -1;
      const sy = y === box.y ? 1 : -1;
      const long = unitOf(c) * 0.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + sx * long, y);
      ctx.lineTo(x + sx * long, y + sy * wall);
      ctx.lineTo(x + sx * wall, y + sy * wall);
      ctx.lineTo(x + sx * wall, y + sy * long);
      ctx.lineTo(x, y + sy * long);
      ctx.closePath();
      ctx.fillStyle = c.fittings;
      ctx.fill();
      ctx.strokeStyle = rgba(shade(c.fittings, -0.6), 0.7);
      ctx.lineWidth = Math.max(0.7, box.h * 0.012);
      ctx.stroke();
    }
  }
  if (c.lock && !broken) {
    drawLock(ctx, box.x + box.w / 2, box.y + box.h, unitOf(c), c.fittings ?? '#4b4d51');
  }
}

function drawBroken(ctx: CanvasRenderingContext2D, box: Box, c: Chest): void {
  const rand = random(c.seed ^ 0x7c0f3e21);
  const side = rand() < 0.5 ? -1 : 1;
  // The lid, off its hinges behind the box and askew, under it.
  const lid: Box = {
    x: box.x + side * box.w * between(rand, 0.02, 0.08),
    y: box.y - box.h * between(rand, 0.42, 0.48),
    w: box.w,
    h: box.h * 0.9,
  };
  // Turned as far as its picture has room for, however wide or deep the chest.
  const turn = turnWithin(
    turnWithin(side * between(rand, 0.1, 0.2), box.w, box.h * 0.3),
    box.h,
    box.w * 0.25,
  );
  drawLid(ctx, lid, turn, { ...c, lock: false }, true);
  drawBox(ctx, box, c, true);
  // The front wall is out: a dark gap with splintered ends, and its board lying before it.
  const gap = { x: box.x + box.w * between(rand, 0.2, 0.3), w: box.w * between(rand, 0.4, 0.5) };
  const y = box.y + box.h;
  const wall = unitOf(c) * 0.1;
  const points: Point[] = [
    { x: gap.x, y: y + wall * 0.15 },
    { x: gap.x + wall * 0.5, y: y - wall * 0.5 },
    { x: gap.x - wall * 0.2, y: y - wall * 1.1 },
    { x: gap.x + gap.w + wall * 0.2, y: y - wall * 1.1 },
    { x: gap.x + gap.w - wall * 0.6, y: y - wall * 0.6 },
    { x: gap.x + gap.w, y: y + wall * 0.15 },
  ];
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = shade(c.wood.color, -0.72);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    const length = box.w * between(rand, 0.18, 0.42);
    drawPlank(
      ctx,
      box.x + box.w * between(rand, 0.2, 0.8),
      box.y + box.h * between(rand, 1.12, 1.26),
      turnWithin((rand() - 0.5) * 0.9, length, box.h * 0.4),
      { length, width: unitOf(c) * between(rand, 0.1, 0.15), splintered: i % 2 ? 'one' : 'both' },
      { ...c.wood, seed: c.seed + 31 * i },
    );
  }
  // What spilled out lies in front, over the boards that fell there.
  const out: Box = {
    x: box.x + box.w * 0.16,
    y: box.y + box.h * 0.9,
    w: box.w * 0.68,
    h: box.h * 0.4,
  };
  drawSpill(ctx, out, c, rand);
  if (c.lock) {
    const x = box.x + box.w * between(rand, 0.3, 0.7);
    drawLock(ctx, x, box.y + box.h * 1.4, unitOf(c), c.fittings ?? '#4b4d51');
  }
}

const GOLD = ['#d2a93c', '#c2952f', '#e0bd58'];
const SILVER = ['#b9bcc0', '#a4a7ad'];
const GEMS = ['#8f2f3c', '#2f6a4a', '#34548f', '#6a3f86'];
const CLOTHS = ['#7d2f2c', '#39543c', '#3a4f74', '#b59a5c', '#5b4470', '#b9ab90'];
const BOOKS = ['#5a2f22', '#2f4436', '#3a3f55', '#6b5230'];
const PAPER = '#d9cba3';

/** A coin lying flat: its rim darker, a glint to the light. */
function drawCoin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rand: Random,
): void {
  const metal = rand() < 0.78 ? GOLD : SILVER;
  const color = metal[Math.floor(rand() * metal.length)];
  const squash = between(rand, 0.6, 1);
  const turn = rand() * Math.PI;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.15, y + r * 0.2, r, r * squash, turn, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 12, 4, 0.45)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * squash, turn, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, -0.5), 0.8);
  ctx.lineWidth = Math.max(0.5, r * 0.18);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x - r * 0.2, y - r * 0.25, r * 0.4, r * 0.4 * squash, turn, 0, Math.PI * 2);
  ctx.fillStyle = rgba(shade(color, 0.6), 0.6);
  ctx.fill();
}

function drawGem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rand: Random,
): void {
  const color = GEMS[Math.floor(rand() * GEMS.length)];
  placed(ctx, x, y, rand() * Math.PI, () => {
    const at = (i: number, k: number): Point => ({
      x: Math.cos((i / 6) * Math.PI * 2) * r * k,
      y: Math.sin((i / 6) * Math.PI * 2) * r * k * 0.85,
    });
    for (const [k, style] of [
      [1, shade(color, -0.25)],
      [0.55, shade(color, 0.35)],
    ] as const) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const p = at(i, k);
        if (i) {
          ctx.lineTo(p.x, p.y);
        } else {
          ctx.moveTo(p.x, p.y);
        }
      }
      ctx.closePath();
      ctx.fillStyle = style;
      ctx.fill();
    }
  });
}

function drawCoins(
  ctx: CanvasRenderingContext2D,
  box: Box,
  r: number,
  count: number,
  rand: Random,
): void {
  for (let i = 0; i < count; i++) {
    const x = box.x + r + rand() * (box.w - 2 * r);
    const y = box.y + r + rand() * (box.h - 2 * r);
    if (rand() < 0.05) {
      drawGem(ctx, x, y, r * 1.1, rand);
    } else {
      drawCoin(ctx, x, y, r, rand);
    }
  }
}

/** Coins spilled out from the box's top edge: most near it, towards its middle, fewer further out. */
function drawSpilledCoins(
  ctx: CanvasRenderingContext2D,
  box: Box,
  r: number,
  count: number,
  rand: Random,
): void {
  for (let i = 0; i < count; i++) {
    const out = rand() ** 1.6;
    const across = (rand() + rand() - 1) * 0.5;
    const x = box.x + box.w / 2 + across * (0.6 + 0.4 * out) * (box.w - 2 * r);
    const y = box.y + r + out * (box.h - 2 * r);
    if (rand() < 0.06) {
      drawGem(ctx, x, y, r * 1.1, rand);
    } else {
      drawCoin(ctx, x, y, r, rand);
    }
  }
}

/** A folded cloth of its own color, swelling a little. */
function drawFolded(ctx: CanvasRenderingContext2D, box: Box, rand: Random): void {
  const main = CLOTHS[Math.floor(rand() * CLOTHS.length)];
  drawCarpet(
    ctx,
    {
      round: false,
      width: box.w,
      height: box.h,
      main,
      pattern: rand() < 0.35 ? 'band' : 'plain',
      patternColor: '#c2a45a',
      borderWidth: 0.08,
      bandInset: 0.12,
      bandWidth: 0.05,
      fringe: false,
      fringeColor: main,
      unevenness: 0.4,
      ragged: 0.1,
      grain: 0.1,
      corner: Math.min(box.w, box.h) * 0.15,
      puff: 0.8,
      crumple: 0.05,
      seed: Math.floor(rand() * 2 ** 31),
    },
    box.x,
    box.y,
  );
}

function drawBook(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rand: Random,
): void {
  const color = BOOKS[Math.floor(rand() * BOOKS.length)];
  placed(ctx, x, y, between(rand, -0.7, 0.7), () => {
    const w = size;
    const h = size * 1.3;
    withCastShadow(ctx, size * 0.12, () => {
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, size * 0.06);
      ctx.fillStyle = color;
      ctx.fill();
    });
    ctx.fillStyle = PAPER;
    ctx.fillRect(w * 0.4, -h * 0.46, w * 0.08, h * 0.92);
    ctx.strokeStyle = rgba(shade(color, 0.45), 0.7);
    ctx.lineWidth = Math.max(0.7, size * 0.05);
    ctx.strokeRect(-w * 0.32, -h * 0.38, w * 0.6, h * 0.76);
  });
}

function drawBottle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rand: Random,
): void {
  const color = ['#3f5c43', '#5a4630', '#465c70'][Math.floor(rand() * 3)];
  const turn = rand() * Math.PI * 2;
  placed(ctx, x, y, turn, () => {
    const trace = () => {
      ctx.beginPath();
      ctx.roundRect(-size * 0.6, -size * 0.25, size * 0.8, size * 0.5, size * 0.16);
      ctx.roundRect(size * 0.15, -size * 0.09, size * 0.42, size * 0.18, size * 0.04);
    };
    withCastShadow(ctx, size * 0.1, () => {
      trace();
      ctx.fillStyle = color;
      ctx.fill();
    });
    ctx.save();
    trace();
    ctx.clip();
    ctx.fillStyle = roundGradient(ctx, size * 0.5, lightOn(turn), 1.1);
    ctx.fillRect(-size, -size, size * 2, size * 2);
    ctx.restore();
    ctx.fillStyle = '#9a7748';
    ctx.fillRect(size * 0.5, -size * 0.07, size * 0.12, size * 0.14);
  });
}

/** A map or letter, rolled, with a ribbon round it. */
function drawScroll(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rand: Random,
): void {
  const turn = between(rand, -0.9, 0.9);
  placed(ctx, x, y, turn, () => {
    const trace = () => {
      ctx.beginPath();
      ctx.roundRect(-size * 0.9, -size * 0.17, size * 1.8, size * 0.34, size * 0.06);
    };
    withCastShadow(ctx, size * 0.1, () => {
      trace();
      ctx.fillStyle = PAPER;
      ctx.fill();
    });
    trace();
    ctx.fillStyle = roundGradient(ctx, size * 0.34, lightOn(turn), 0.7);
    ctx.fill();
    ctx.fillStyle = '#8d3a32';
    ctx.fillRect(-size * 0.07, -size * 0.17, size * 0.14, size * 0.34);
  });
}

function drawOdds(
  ctx: CanvasRenderingContext2D,
  box: Box,
  size: number,
  count: number,
  rand: Random,
): void {
  const kinds = [drawScroll, drawBook, drawBottle, drawBook, drawBottle];
  for (let i = 0; i < count; i++) {
    const x = box.x + ((i + between(rand, 0.35, 0.65)) / count) * box.w;
    const y = box.y + between(rand, 0.35, 0.65) * box.h;
    kinds[i % kinds.length](ctx, x, y, size, rand);
  }
}

/** What is in the open box. */
function drawContents(ctx: CanvasRenderingContext2D, box: Box, c: Chest, rand: Random): void {
  if (c.contents === 'treasure') {
    const r = unitOf(c) * 0.042;
    drawCoins(ctx, box, r, Math.round((box.w * box.h) / (r * r * 1.5)), rand);
  } else if (c.contents === 'cloth') {
    for (let i = 0; i < 3; i++) {
      drawFolded(
        ctx,
        {
          x: box.x + box.w * (i / 3) + between(rand, -0.01, 0.03) * box.w,
          y: box.y + between(rand, 0.03, 0.12) * box.h,
          w: box.w * between(rand, 0.31, 0.36),
          h: box.h * between(rand, 0.78, 0.88),
        },
        rand,
      );
    }
  } else if (c.contents === 'odds') {
    drawOdds(ctx, box, unitOf(c) * 0.3, 5, rand);
  }
}

/** What has fallen out of a broken chest. */
function drawSpill(ctx: CanvasRenderingContext2D, box: Box, c: Chest, rand: Random): void {
  if (c.contents === 'treasure') {
    drawSpilledCoins(ctx, box, unitOf(c) * 0.042, 60, rand);
  } else if (c.contents === 'cloth') {
    drawFolded(ctx, { ...box, x: box.x + box.w * 0.2, w: box.w * 0.6 }, rand);
  } else if (c.contents === 'odds') {
    drawOdds(ctx, box, unitOf(c) * 0.24, 2, rand);
  }
}
