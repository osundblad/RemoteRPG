import { between, random, Random } from './noise';
import { mixColors, shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { fillWood, lightOn, placed, roundGradient } from './wood-pieces';

/**
 * Firewood seen from above: a neat stack of logs side by side, in a row or a few rows, or a pile thrown down, logs lying
 * every way, more of them and higher towards its middle.
 */

/** A wood's bark, and the wood within, which a split log shows. */
export const FIREWOODS: Record<string, { label: string; bark: string; inside: string }> = {
  birch: { label: 'Birch', bark: '#cfc9bb', inside: '#d6b585' },
  oak: { label: 'Oak', bark: '#5d4a39', inside: '#b58a58' },
  pine: { label: 'Pine', bark: '#7c5139', inside: '#d8b076' },
};

/** Which logs there are. */
export const LOGS: Record<string, { label: string; split: number }> = {
  both: { label: 'Split and round', split: 0.65 },
  split: { label: 'Split', split: 1 },
  round: { label: 'Round', split: 0 },
};

/** A log's length, in squares, about. */
export const LOG_LENGTH = 0.5;
/** A log's width, in squares, about. */
const LOG_WIDTH = 0.1;
/** The space round a stack for its logs to lie unevenly in, in squares. */
export const STACK_MARGIN = 0.08;

/** A log: its middle, the way it lies, its size (in pixels), and how high it lies (0 the bottom, 1 the top). */
export interface Log {
  x: number;
  y: number;
  turn: number;
  length: number;
  width: number;
  height: number;
  split: boolean;
  wood: string;
  seed: number;
}

/** What the logs are of: a wood, or a mix of them all. */
export interface Firewood {
  wood: string;
  /** The share of the logs that are split. */
  split: number;
}

function newLog(look: Firewood, rand: Random, square: number) {
  const woods = Object.keys(FIREWOODS);
  return {
    length: between(rand, 0.86, 1) * LOG_LENGTH * square,
    width: between(rand, 0.8, 1.25) * LOG_WIDTH * square,
    split: rand() < look.split,
    wood: look.wood === 'mixed' ? woods[Math.floor(rand() * woods.length)] : look.wood,
    seed: Math.floor(rand() * 2 ** 31),
  };
}

/**
 * A stack {@code width} × {@code height} pixels: rows of logs beside each other, each row as deep as a log is long, two
 * layers of them, the lower showing between the upper. The messier, the more askew they lie.
 */
export function stackLogs(
  width: number,
  height: number,
  rows: number,
  look: Firewood,
  messiness: number,
  square: number,
  seed: number,
): Log[] {
  const rand = random(seed ^ 0x6c62272e);
  const margin = STACK_MARGIN * square;
  const depth = (height - 2 * margin) / rows;
  const logs: Log[] = [];
  for (const layer of [0, 1]) {
    for (let row = 0; row < rows; row++) {
      let x = margin + (layer ? 0 : LOG_WIDTH * square * 0.5);
      for (;;) {
        const log = newLog(look, rand, square);
        if (x + log.width > width - margin) {
          break;
        }
        const length = Math.min(log.length, depth * 0.99);
        logs.push({
          ...log,
          length,
          x: x + log.width / 2 + between(rand, -1, 1) * messiness * 0.02 * square,
          y:
            margin +
            (row + 0.5) * depth +
            between(rand, -1, 1) * ((depth - length) / 2 + (messiness * margin) / 2),
          turn: Math.PI / 2 + between(rand, -1, 1) * (0.015 + messiness * 0.11),
          height: layer ? between(rand, 0.75, 1) : 0.15,
        });
        // Not quite shoulder to shoulder, so what lies below shows here and there.
        x += log.width * between(rand, 0.95, 1.03 + messiness * 0.2);
      }
    }
  }
  return logs;
}

/**
 * A pile {@code size} pixels across: logs lying every way, the middle of each nearer the pile's middle than evenly
 * spread, and higher the nearer; here and there one has rolled off to the edge.
 */
export function pileLogs(size: number, look: Firewood, square: number, seed: number): Log[] {
  const rand = random(seed ^ 0x3ad8025f);
  const across = size / square;
  const count = Math.round(34 * across * across);
  const logs: Log[] = [];
  for (let i = 0; i < count; i++) {
    const log = newLog(look, rand, square);
    const length = Math.min(log.length, size * 0.45);
    const room = size / 2 - Math.hypot(length, log.width) / 2 - 0.03 * square;
    const stray = rand() < 0.06;
    const out = stray ? between(rand, 0.9, 1) : rand() ** 0.95;
    const angle = rand() * Math.PI * 2;
    logs.push({
      ...log,
      length,
      x: size / 2 + Math.cos(angle) * out * room,
      y: size / 2 + Math.sin(angle) * out * room,
      turn: rand() * Math.PI * 2,
      height: stray ? 0.05 : Math.max(0, Math.min(1, (1 - out) * 0.75 + rand() * 0.25)),
    });
  }
  return logs.sort((a, b) => a.height - b.height);
}

/** Draws the logs, the first at the bottom. */
export function drawLogs(ctx: CanvasRenderingContext2D, logs: readonly Log[], wear: number): void {
  for (const log of logs) {
    drawLog(ctx, log, wear);
  }
}

function drawLog(ctx: CanvasRenderingContext2D, log: Log, wear: number): void {
  const { bark, inside } = FIREWOODS[log.wood] ?? FIREWOODS['oak'];
  const rand = random(log.seed ^ 0x41c64e6d);
  // Weathered wood greys. Each log has its own shade, the darker the lower it lies, in the shade of those over it: laid
  // over it, so all logs of a wood are cut from the same texture.
  const own = (color: string) => mixColors(color, '#8d8577', wear * 0.5);
  const tone = between(rand, -0.1, 0.08) - (1 - log.height) * 0.36;
  const x = log.length / 2;
  const y = log.width / 2;
  const slant = between(rand, -0.25, 0.25) * log.width;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(-x, -y + Math.abs(slant) * 0.3);
    ctx.lineTo(x - Math.max(0, slant), -y);
    ctx.lineTo(x - Math.max(0, -slant), y);
    ctx.lineTo(-x, y);
    ctx.closePath();
  };
  const light = lightOn(log.turn);
  placed(ctx, log.x, log.y, log.turn, () => {
    const color = own(log.split ? inside : bark);
    withCastShadow(
      ctx,
      log.width * (0.2 + 0.25 * log.height),
      () => {
        trace();
        ctx.fillStyle = color;
        ctx.fill();
      },
      1.2,
    );
    fillWood(ctx, trace, { color, paint: null, wear: 0, seed: log.seed }, log.length, log.width);
    if (log.split) {
      // Two faces meeting in an edge, one to the light; bark left along one side now and then.
      const edge = between(rand, -0.3, 0.3) * log.width;
      const up = light.y < 0;
      ctx.save();
      trace();
      ctx.clip();
      ctx.fillStyle = up ? 'rgba(255, 248, 228, 0.16)' : 'rgba(12, 8, 4, 0.3)';
      ctx.fillRect(-x, -y, log.length, edge + y);
      ctx.fillStyle = up ? 'rgba(12, 8, 4, 0.3)' : 'rgba(255, 248, 228, 0.16)';
      ctx.fillRect(-x, edge, log.length, y - edge);
      if (rand() < 0.55) {
        ctx.fillStyle = own(bark);
        const side = rand() < 0.5 ? -1 : 1;
        ctx.fillRect(-x, side < 0 ? -y : y - log.width * 0.22, log.length, log.width * 0.22);
      }
      ctx.restore();
    } else {
      ctx.save();
      trace();
      ctx.clip();
      // Bark: birch with its dark dashes across it, others furrowed along it.
      ctx.strokeStyle = softInk(shade(color, -0.65), log.wood === 'birch' ? 0.65 : 0.45);
      const marks = log.wood === 'birch' ? 6 : 8;
      for (let i = 0; i < marks; i++) {
        const at = between(rand, -0.95, 0.95) * x;
        const across = between(rand, -0.9, 0.9) * y;
        const [dx, dy] =
          log.wood === 'birch'
            ? [0, log.width * between(rand, 0.1, 0.35)]
            : [log.length * between(rand, 0.08, 0.25), 0];
        ctx.lineWidth = Math.max(0.7, log.width * between(rand, 0.06, 0.12));
        ctx.beginPath();
        ctx.moveTo(at, across);
        ctx.lineTo(at + dx, across + dy);
        ctx.stroke();
      }
      ctx.restore();
      trace();
      ctx.fillStyle = roundGradient(ctx, log.width, light, 1);
      ctx.fill();
      // The sawn ends, just seen.
      ctx.fillStyle = own(inside);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * (x - log.width * 0.1), 0, log.width * 0.1, y * 0.86, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    trace();
    ctx.fillStyle = tone > 0 ? `rgba(255, 250, 235, ${tone})` : `rgba(10, 7, 4, ${-tone})`;
    ctx.fill();
    trace();
    ctx.strokeStyle = softInk(shade(color, -0.65), 0.55);
    ctx.lineWidth = Math.max(0.7, log.width * 0.06);
    ctx.stroke();
  });
}
