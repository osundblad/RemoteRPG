import { rgba, shade } from './object-generator';

/** Carvings seen from above, in relief in the wood's own color, lit from the top left as everything is. */

export type Carving =
  'scroll' | 'shell' | 'leaf' | 'sun' | 'fish' | 'skull' | 'claw' | 'vine' | 'thorns' | 'groove';

export const CARVINGS: readonly Carving[] = [
  'scroll',
  'shell',
  'leaf',
  'sun',
  'fish',
  'skull',
  'claw',
  'vine',
  'thorns',
  'groove',
];

/** Where a carving is: its middle and size, how it is turned, whether it is seen in a mirror. */
export interface Carved {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  mirrored: boolean;
}

type Ctx = CanvasRenderingContext2D;

/**
 * Fills a shape as a raised carving: its shadow, the wood, its rim, and the light along its top left. The light's side
 * is the picture's, however the carving is turned.
 */
function raise(ctx: Ctx, trace: () => void, color: string, depth: number, at: Carved): void {
  const cos = Math.cos(-at.angle);
  const sin = Math.sin(-at.angle);
  const flip = at.mirrored ? -1 : 1;
  const shift = (d: number) => ctx.translate((d * cos - d * sin) * flip, d * sin + d * cos);
  ctx.save();
  shift(depth * 0.8);
  trace();
  ctx.fillStyle = rgba(shade(color, -0.75), 0.6);
  ctx.fill();
  ctx.restore();
  ctx.save();
  shift(-depth * 0.4);
  trace();
  ctx.fillStyle = shade(color, 0.3);
  ctx.fill();
  ctx.restore();
  trace();
  ctx.fillStyle = shade(color, 0.04);
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, -0.6), 0.75);
  ctx.lineWidth = Math.max(0.5, depth * 0.45);
  ctx.stroke();
}

/** A cut line: dark, with the light on its lower right edge. */
function cut(ctx: Ctx, trace: () => void, color: string, width: number): void {
  trace();
  ctx.strokeStyle = rgba(shade(color, -0.65), 0.8);
  ctx.lineWidth = width;
  ctx.stroke();
}

const path = (ctx: Ctx, points: readonly (readonly [number, number])[], close = true) => {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) {
    ctx.closePath();
  }
};

/** A leaf from (0, 0) pointing to the right, {@code l} long. */
function leafPath(ctx: Ctx, l: number, wide = 0.36): void {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(l * 0.2, -l * wide * 1.3, l * 0.7, -l * wide, l, 0);
  ctx.bezierCurveTo(l * 0.7, l * wide, l * 0.2, l * wide * 1.3, 0, 0);
  ctx.closePath();
}

const DRAW: Record<
  Carving,
  (ctx: Ctx, r: number, color: string, depth: number, at: Carved) => void
> = {
  scroll(ctx, r, color, depth) {
    const spiral = (dx: number, dy: number, style: string, width: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        const a = t * Math.PI * 3.2;
        const far = (r - depth) * (1 - t * 0.82);
        ctx.lineTo(Math.cos(a) * far + dx, Math.sin(a) * far + dy);
      }
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    ctx.lineCap = 'round';
    spiral(depth * 0.5, depth * 0.6, rgba(shade(color, -0.75), 0.6), depth * 2);
    spiral(0, 0, shade(color, 0.05), depth * 1.7);
    spiral(-depth * 0.3, -depth * 0.3, rgba(shade(color, 0.4), 0.8), depth * 0.6);
  },
  shell(ctx, r, color, depth, at) {
    const rim = (i: number, n: number) => Math.PI * (1.1 + 0.8 * (i / n));
    const points: [number, number][] = [[0, r * 0.8]];
    const ribs = 6;
    for (let i = 0; i <= ribs * 2; i++) {
      const far = r * (i % 2 ? 1.08 : 0.94) * 1.1;
      const a = rim(i, ribs * 2);
      points.push([Math.cos(a) * far, Math.sin(a) * far + r * 0.35]);
    }
    raise(ctx, () => path(ctx, points), color, depth, at);
    for (let i = 1; i < ribs; i++) {
      const a = rim(i, ribs);
      cut(
        ctx,
        () =>
          path(
            ctx,
            [
              [0, r * 0.65],
              [Math.cos(a) * r, Math.sin(a) * r + r * 0.35],
            ],
            false,
          ),
        color,
        depth * 0.5,
      );
    }
  },
  leaf(ctx, r, color, depth, at) {
    ctx.translate(-r, 0);
    raise(ctx, () => leafPath(ctx, r * 2), color, depth, at);
    cut(
      ctx,
      () =>
        path(
          ctx,
          [
            [0, 0],
            [r * 1.75, 0],
          ],
          false,
        ),
      color,
      depth * 0.6,
    );
    for (const t of [0.35, 0.75, 1.15]) {
      for (const s of [-1, 1]) {
        cut(
          ctx,
          () =>
            path(
              ctx,
              [
                [r * t, 0],
                [r * (t + 0.35), s * r * 0.36],
              ],
              false,
            ),
          color,
          depth * 0.4,
        );
      }
    }
  },
  sun(ctx, r, color, depth, at) {
    const points: [number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const far = i % 2 ? r * 0.62 : r * (i % 4 ? 0.86 : 1.05);
      points.push([Math.cos(a) * far, Math.sin(a) * far]);
    }
    raise(ctx, () => path(ctx, points), color, depth, at);
    raise(
      ctx,
      () => {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.5, r * 0.5, 0, 0, Math.PI * 2);
      },
      color,
      depth * 0.8,
      at,
    );
  },
  fish(ctx, r, color, depth, at) {
    raise(
      ctx,
      () => {
        ctx.beginPath();
        ctx.moveTo(-r * 1.05, 0);
        ctx.bezierCurveTo(-r * 0.6, -r * 0.75, r * 0.2, -r * 0.6, r * 0.55, -r * 0.1);
        ctx.lineTo(r * 1.1, -r * 0.5);
        ctx.lineTo(r * 0.95, 0);
        ctx.lineTo(r * 1.1, r * 0.5);
        ctx.lineTo(r * 0.55, r * 0.1);
        ctx.bezierCurveTo(r * 0.2, r * 0.6, -r * 0.6, r * 0.75, -r * 1.05, 0);
        ctx.closePath();
      },
      color,
      depth,
      at,
    );
    for (const x of [-0.45, -0.15, 0.15]) {
      cut(
        ctx,
        () => {
          ctx.beginPath();
          ctx.arc(x * r - r * 0.25, 0, r * 0.4, -0.75, 0.75);
        },
        color,
        depth * 0.5,
      );
    }
    ctx.beginPath();
    ctx.ellipse(-r * 0.7, -r * 0.12, r * 0.1, r * 0.1, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, -0.75);
    ctx.fill();
  },
  skull(ctx, r, color, depth, at) {
    const pale = shade(color, 0.12);
    raise(
      ctx,
      () => {
        ctx.beginPath();
        ctx.moveTo(-r * 0.45, r * 0.95);
        ctx.lineTo(-r * 0.5, r * 0.45);
        ctx.bezierCurveTo(-r * 1.05, r * 0.3, -r, -r, 0, -r);
        ctx.bezierCurveTo(r, -r, r * 1.05, r * 0.3, r * 0.5, r * 0.45);
        ctx.lineTo(r * 0.45, r * 0.95);
        ctx.closePath();
      },
      pale,
      depth,
      at,
    );
    ctx.fillStyle = shade(color, -0.82);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * r * 0.38, -r * 0.08, r * 0.25, r * 0.28, s * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    path(ctx, [
      [0, r * 0.18],
      [r * 0.13, r * 0.42],
      [-r * 0.13, r * 0.42],
    ]);
    ctx.fill();
    for (const x of [-0.22, 0, 0.22]) {
      cut(
        ctx,
        () =>
          path(
            ctx,
            [
              [x * r, r * 0.6],
              [x * r, r * 0.95],
            ],
            false,
          ),
        color,
        depth * 0.6,
      );
    }
  },
  claw(ctx, r, color, depth, at) {
    // A foot's three talons, spread and curved to their points, and the one behind.
    for (const [turn, long] of [
      [Math.PI, 0.6],
      [-0.95, 1.15],
      [0.95, 1.15],
      [0, 1.3],
    ]) {
      ctx.save();
      ctx.rotate(turn);
      raise(
        ctx,
        () => {
          ctx.beginPath();
          ctx.moveTo(-r * 0.26, 0);
          ctx.bezierCurveTo(-r * 0.3, r * long * 0.5, -r * 0.16, r * long * 0.75, 0, r * long);
          ctx.bezierCurveTo(r * 0.16, r * long * 0.75, r * 0.3, r * long * 0.5, r * 0.26, 0);
          ctx.closePath();
        },
        color,
        depth,
        { ...at, angle: at.angle + turn },
      );
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, r * long * 0.66);
      ctx.lineTo(0, r * long);
      ctx.lineTo(r * 0.15, r * long * 0.66);
      ctx.closePath();
      ctx.fillStyle = rgba(shade(color, -0.75), 0.85);
      ctx.fill();
      ctx.restore();
    }
    raise(
      ctx,
      () => {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.4, r * 0.36, 0, 0, Math.PI * 2);
      },
      color,
      depth,
      at,
    );
  },
  vine: (ctx, r, color, depth, at) => stem(ctx, r, color, depth, at, false),
  thorns: (ctx, r, color, depth, at) => stem(ctx, r, color, depth, at, true),
  groove(ctx, r, color, depth, at) {
    // A line cut round a panel, its lower right edge catching the light.
    const round = Math.min(at.w, at.h) * 0.2;
    for (const [off, style] of [
      [depth * 0.6, rgba(shade(color, 0.45), 0.55)],
      [0, rgba(shade(color, -0.6), 0.75)],
    ] as const) {
      ctx.beginPath();
      ctx.roundRect(-at.w / 2 + off, -at.h / 2 + off, at.w, at.h, round);
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(0.6, depth * 0.8);
      ctx.stroke();
    }
  },
};

/** A stem winding along x, its leaves on both sides, or thorns. */
function stem(
  ctx: Ctx,
  _r: number,
  color: string,
  depth: number,
  at: Carved,
  thorny: boolean,
): void {
  const long = at.w;
  const wave = at.h * 0.2;
  const turns = Math.max(1, Math.round(long / (at.h * 1.9)));
  const y = (t: number) => Math.sin(t * turns * Math.PI * 2) * wave;
  const line = (dx: number, dy: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      ctx.lineTo((i / 40 - 0.5) * long + dx, y(i / 40) + dy);
    }
  };
  ctx.lineCap = 'round';
  for (const [d, style, width] of [
    [depth * 0.7, rgba(shade(color, -0.75), 0.6), depth * 1.6],
    [0, shade(color, 0.02), depth * 1.5],
    [-depth * 0.3, rgba(shade(color, 0.4), 0.7), depth * 0.5],
  ] as const) {
    line(d, d);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  const count = turns * 4;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const up = i % 2 ? 1 : -1;
    const turn = up * (thorny ? 1.25 : 0.75);
    ctx.save();
    ctx.translate((t - 0.5) * long, y(t));
    ctx.rotate(turn);
    const l = at.h * (thorny ? 0.3 : 0.42);
    raise(
      ctx,
      () =>
        thorny
          ? path(ctx, [
              [0, -l * 0.28],
              [l * 1.1, l * 0.1],
              [0, l * 0.28],
            ])
          : leafPath(ctx, l, 0.4),
      color,
      depth * 0.7,
      { ...at, angle: at.angle + turn },
    );
    ctx.restore();
  }
}

/** Draws a carving in the wood's {@code color}. */
export function drawCarving(ctx: Ctx, design: Carving, at: Carved, color: string): void {
  const r = Math.min(at.w, at.h) / 2;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(at.angle);
  if (at.mirrored) {
    ctx.scale(-1, 1);
  }
  ctx.lineJoin = 'round';
  DRAW[design](ctx, r, color, Math.max(0.7, Math.min(2.2, r * 0.12)), at);
  ctx.restore();
}
