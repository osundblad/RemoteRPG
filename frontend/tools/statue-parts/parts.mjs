import { dome } from './style.mjs';

/**
 * The statue parts, drawn as shapes in the shared style (see style.mjs). Every part faces down (south) and is lit from
 * the top left. Figure parts (bodies, arms, shoulders, wings) share one 200 by 200 space with the figure's center at
 * (100, 100); heads and held things have small boxes of their own. Where each part attaches, and its joints, are in
 * src/app/objects/statue-parts.ts, in the same units.
 */

/** The figure's right arm is on the left of the picture; a part for its left arm is this one mirrored. */

/** A scalloped ring around (cx, cy): a fur collar. */
function scallops(cx, cy, rx, ry, count, depth) {
  let d = '';
  for (let i = 0; i <= count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    if (i === 0) {
      d += `M${x.toFixed(1)} ${y.toFixed(1)}`;
    } else {
      const m = a - Math.PI / count;
      const bx = cx + Math.cos(m) * (rx + depth);
      const by = cy + Math.sin(m) * (ry + depth);
      d += ` Q${bx.toFixed(1)} ${by.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  return d + ' Z';
}

/** A shoulder plate over the shoulder at (cx, cy): side -1 for the figure's right, 1 for its left. */
function plate(cx, cy, side, w, h, tone, extra = {}) {
  const p = (dx, dy) => `${(cx + side * dx).toFixed(1)} ${(cy + dy).toFixed(1)}`;
  return {
    d:
      `M${p(-w * 0.45, -h * 0.55)} C${p(-w * 0.1, -h * 0.8)} ${p(w * 0.45, -h * 0.75)} ${p(w * 0.6, -h * 0.35)} ` +
      `C${p(w * 0.75, 0)} ${p(w * 0.7, h * 0.45)} ${p(w * 0.5, h * 0.7)} ` +
      `C${p(w * 0.2, h * 0.75)} ${p(-w * 0.25, h * 0.55)} ${p(-w * 0.45, h * 0.35)} ` +
      `C${p(-w * 0.55, h * 0.1)} ${p(-w * 0.55, -h * 0.3)} ${p(-w * 0.45, -h * 0.55)} Z`,
    tone,
    shade:
      side < 0
        ? `M${p(-w * 0.45, h * 0.1)} C${p(0, h * 0.35)} ${p(w * 0.4, h * 0.3)} ${p(w * 0.65, h * 0.05)} L${p(w * 0.5, h * 0.8)} L${p(-w * 0.5, h * 0.6)} Z`
        : `M${p(w * 0.7, -h * 0.4)} C${p(w * 0.3, 0)} ${p(-w * 0.1, h * 0.2)} ${p(-w * 0.5, h * 0.15)} L${p(-w * 0.5, h * 0.6)} L${p(w * 0.6, h * 0.8)} Z`,
    ...extra,
  };
}

/** A small fist or hand, its knuckles to the front. */
const fist = (cx, cy, tone = 0.8) => ({
  d: `M${cx - 7} ${cy - 5} C${cx - 7} ${cy - 10} ${cx + 7} ${cy - 10} ${cx + 7} ${cy - 5} L${cx + 7} ${cy + 4} C${cx + 7} ${cy + 8} ${cx - 7} ${cy + 8} ${cx - 7} ${cy + 4} Z`,
  tone,
  shade: `M${cx + 1} ${cy - 9} C${cx + 8} ${cy - 6} ${cx + 8} ${cy + 6} ${cx + 1} ${cy + 8} Z`,
  lines: [
    `M${cx - 6} ${cy - 1.5} L${cx + 6} ${cy - 1.5}`,
    `M${cx - 6} ${cy + 2} L${cx + 6} ${cy + 2}`,
  ],
});

/** A bare hand seen from above, its fingers curled to the front. */
const hand = (cx, cy, tone = 0.84) =>
  dome(cx, cy, 5.5, 5.5, tone, {
    lines: [
      `M${cx - 3} ${cy + 3.5} L${cx - 3} ${cy + 5}`,
      `M${cx} ${cy + 4} L${cx} ${cy + 5.5}`,
      `M${cx + 3} ${cy + 3.5} L${cx + 3} ${cy + 5}`,
    ],
  });

/** Curls of hair: small domes in rings round (cx, cy), leaving the front ({@code bare} radians either side) bare. */
function curls(cx, cy, rings, bare = 0) {
  const shapes = [];
  for (const [rx, ry, count, r] of rings) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (rx % 7) * 0.1;
      if (bare && Math.abs(((a - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < bare) {
        continue;
      }
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      shapes.push(
        dome(+x.toFixed(1), +y.toFixed(1), r, r, 0.78, {
          grooves: [
            `M${(x - r * 0.5).toFixed(1)} ${(y + r * 0.1).toFixed(1)} C${(x - r * 0.3).toFixed(1)} ${(y - r * 0.5).toFixed(1)} ${(x + r * 0.4).toFixed(1)} ${(y - r * 0.4).toFixed(1)} ${(x + r * 0.3).toFixed(1)} ${(y + r * 0.2).toFixed(1)}`,
          ],
        }),
      );
    }
  }
  return shapes;
}

/**
 * A face lying flat, looking up, its brow to the back (up): brows, closed eyes, nose, lips and chin, drawn round
 * (cx, cy) at {@code k} times the size of the giant face's.
 */
function face(cx, cy, k, tone = 0.84) {
  const P = (x, y) => `${(cx + (x - 100) * k).toFixed(1)} ${(cy + (y - 108) * k).toFixed(1)}`;
  const path = (d) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => P(+x, +y));
  return [
    {
      d: path(
        'M100 30 C142 30 168 60 168 100 C168 146 140 184 100 188 C60 184 32 146 32 100 C32 60 58 30 100 30 Z',
      ),
      tone,
      shade: path(
        'M112 32 C150 40 170 76 166 120 C160 160 136 184 104 188 C130 160 136 100 112 32 Z',
      ),
      light: path('M60 52 C74 40 92 38 104 40 L80 70 Z'),
      grooves: [
        path('M54 86 C64 78 80 78 90 84'),
        path('M110 84 C120 78 136 78 146 86'),
        path('M70 130 C72 140 76 146 80 150'),
        path('M130 130 C128 140 124 146 120 150'),
        path('M88 172 C96 176 104 176 112 172'),
      ],
    },
    {
      d: path('M58 98 C66 91 82 91 90 98 C82 105 66 105 58 98 Z'),
      tone: tone - 0.06,
      grooves: [path('M58 98 C66 104 82 104 90 98')],
    },
    {
      d: path('M110 98 C118 91 134 91 142 98 C134 105 118 105 110 98 Z'),
      tone: tone - 0.08,
      grooves: [path('M110 98 C118 104 134 104 142 98')],
    },
    {
      d: path('M96 92 C94 110 86 124 88 132 C94 138 106 138 112 132 C114 124 106 110 104 92 Z'),
      tone: tone + 0.04,
      shade: path('M100 92 L104 92 C106 110 114 124 112 132 C108 136 104 137 100 137 Z'),
      lines: [path('M92 131 C94 133 96 133 97 131'), path('M103 131 C104 133 106 133 108 131')],
    },
    {
      d: path('M80 152 C88 146 96 148 100 150 C104 148 112 146 120 152 C112 155 88 155 80 152 Z'),
      tone: tone - 0.04,
    },
    { d: path('M82 153 C90 162 110 162 118 153 C110 156 90 156 82 153 Z'), tone: tone + 0.02 },
  ];
}

/** A point on the serpent's spiral at t (0 the tail outside, 1 the middle), and the body's half-width there. */
function spiral(t) {
  const angle = -Math.PI * 0.4 + t * Math.PI * 2 * 2.1;
  const radius = 72 - t * 56;
  return {
    x: 100 + Math.cos(angle) * radius,
    y: 100 + Math.sin(angle) * radius * 0.95,
    r: 1.5 + Math.min(1, t * 2.2) * 13,
  };
}

/** A length of the serpent's coiled body from t = from to t = to: a tube with scale bands across its back. */
function coil(from, to) {
  const steps = Math.round((to - from) * 90);
  const points = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).map(
    (t) => {
      const p = spiral(t);
      const q = spiral(t + 0.002);
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      return { ...p, nx: -(q.y - p.y) / len, ny: (q.x - p.x) / len };
    },
  );
  const edge = (side) =>
    points.map(
      (p) => `${(p.x + p.nx * p.r * side).toFixed(1)} ${(p.y + p.ny * p.r * side).toFixed(1)}`,
    );
  const left = edge(1);
  const right = edge(-1).reverse();
  // The tail tapers to a point; the other ends are hidden under the next length.
  return {
    d: `M${left[0]} L${left.slice(1).join(' L')} L${right.join(' L')} Z`,
    tone: 0.8,
    shade: `M${edge(-1).join(' L')} L${points
      .map((p) => `${(p.x - p.nx * p.r * 0.2).toFixed(1)} ${(p.y - p.ny * p.r * 0.2).toFixed(1)}`)
      .reverse()
      .join(' L')} Z`,
    // A ridge along the back, and scales all over.
    grooves: [
      `M${points.map((p) => `${(p.x + p.nx * p.r * 0.15).toFixed(1)} ${(p.y + p.ny * p.r * 0.15).toFixed(1)}`).join(' L')}`,
    ],
    hatch: scaleField(20, 20, 180, 180, 5),
  };
}

/** Points along a smooth curve through the given points (Catmull-Rom), {@code per} between each pair. */
function curve(points, per = 8) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (a, b, c, d) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: at(p0[0], p1[0], p2[0], p3[0]), y: at(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  const last = points[points.length - 1];
  out.push({ x: last[0], y: last[1] });
  return out;
}

const fmt = (n) => n.toFixed(1);

/**
 * A tube along a smooth curve through {@code points}, its half-width going from {@code from} to {@code to}: a leg, a
 * tail, a neck. Round at the end ({@code tip}: pointed instead), open (square) at the start, where it joins the body.
 * With {@code bands}, carved rings across it every so often (scales, the segments of a tail).
 */
function tube(
  points,
  from,
  to,
  { tone = 0.8, bands = 0, tip = false, shadeSide = 1, extra = {} } = {},
) {
  const path = curve(points);
  const n = path.length;
  const frames = path.map((p, i) => {
    const q = path[Math.min(n - 1, i + 1)];
    const o = path[Math.max(0, i - 1)];
    const len = Math.hypot(q.x - o.x, q.y - o.y) || 1;
    const r = from + ((to - from) * i) / (n - 1);
    return {
      ...p,
      nx: -(q.y - o.y) / len,
      ny: (q.x - o.x) / len,
      r,
      tx: (q.x - o.x) / len,
      ty: (q.y - o.y) / len,
    };
  });
  const side = (k, scale = 1) =>
    frames.map((f) => `${fmt(f.x + f.nx * f.r * k * scale)} ${fmt(f.y + f.ny * f.r * k * scale)}`);
  const end = frames[n - 1];
  const cap = tip
    ? [`${fmt(end.x + end.tx * end.r * 2.2)} ${fmt(end.y + end.ty * end.r * 2.2)}`]
    : Array.from({ length: 5 }, (_, i) => {
        const a = Math.PI / 2 - (Math.PI * (i + 1)) / 6;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        return `${fmt(end.x + (end.nx * c + end.tx * sn) * end.r)} ${fmt(end.y + (end.ny * c + end.ty * sn) * end.r)}`;
      });
  const left = side(1);
  const right = side(-1).reverse();
  return {
    d: `M${left[0]} L${[...left.slice(1), ...cap, ...right].join(' L')} Z`,
    tone,
    shade: `M${side(-shadeSide).join(' L')} L${side(-shadeSide * 0.1)
      .reverse()
      .join(' L')} Z`,
    grooves: bands
      ? frames
          .filter((_, i) => i > 0 && i % bands === 0 && i < n - 1)
          .map(
            (f) =>
              `M${fmt(f.x + f.nx * f.r * 0.85)} ${fmt(f.y + f.ny * f.r * 0.85)} Q${fmt(f.x + f.tx * f.r * 0.4)} ${fmt(f.y + f.ty * f.r * 0.4)} ${fmt(f.x - f.nx * f.r * 0.85)} ${fmt(f.y - f.ny * f.r * 0.85)}`,
          )
      : [],
    ...extra,
  };
}

/** Claws at the end of a limb: {@code count} small hooked points spread across its end, pointing along it. */
function claws(x, y, angle, spread, length, count = 3) {
  return Array.from({ length: count }, (_, i) => {
    const offset = (i - (count - 1) / 2) * spread;
    const bx = x - Math.sin(angle) * offset;
    const by = y + Math.cos(angle) * offset;
    const tx = bx + Math.cos(angle) * length;
    const ty = by + Math.sin(angle) * length;
    const w = length * 0.32;
    return {
      d: `M${fmt(bx - Math.sin(angle) * w)} ${fmt(by + Math.cos(angle) * w)} Q${fmt(tx - Math.sin(angle) * w * 0.4)} ${fmt(ty + Math.cos(angle) * w * 0.4)} ${fmt(tx)} ${fmt(ty)} Q${fmt(bx + Math.cos(angle) * length * 0.5)} ${fmt(by + Math.sin(angle) * length * 0.5)} ${fmt(bx + Math.sin(angle) * w)} ${fmt(by - Math.cos(angle) * w)} Z`,
      tone: 0.72,
      steady: true,
      thin: true,
    };
  });
}

/** Rows of overlapping scales over a box, as carved arcs; clipped to the shape they are given to. */
function scaleField(x0, y0, x1, y1, size) {
  const arcs = [];
  for (let row = 0, y = y0; y < y1; row++, y += size * 0.62) {
    for (let x = x0 + (row % 2) * size * 0.5; x < x1; x += size) {
      arcs.push(
        `M${fmt(x - size * 0.5)} ${fmt(y)} Q${fmt(x)} ${fmt(y + size * 0.62)} ${fmt(x + size * 0.5)} ${fmt(y)}`,
      );
    }
  }
  return arcs;
}

/** Short strokes of fur over a box, leaning {@code angle} radians; clipped to the shape they are given to. */
function furField(x0, y0, x1, y1, spacing, angle, length) {
  const strokes = [];
  let k = 0;
  for (let y = y0; y < y1; y += spacing) {
    for (let x = x0 + ((k++ * 7) % 5) * spacing * 0.2; x < x1; x += spacing * 1.3) {
      const a = angle + Math.sin(x * 0.37 + y * 0.21) * 0.35;
      strokes.push(
        `M${fmt(x)} ${fmt(y)} L${fmt(x + Math.cos(a) * length)} ${fmt(y + Math.sin(a) * length)}`,
      );
    }
  }
  return strokes;
}

/** A shaggy ring of pointed locks round (cx, cy): a mane. */
function locks(cx, cy, inner, outer, count, seed = 1) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const a0 = (i / count) * Math.PI * 2;
    const a1 = ((i + 0.5) / count) * Math.PI * 2;
    const wobble = 1 + Math.sin(i * 2.7 + seed) * 0.12;
    const base = (a) => `${fmt(cx + Math.cos(a) * inner)} ${fmt(cy + Math.sin(a) * inner * 1.05)}`;
    const tip = `${fmt(cx + Math.cos(a1 + 0.12) * outer * wobble)} ${fmt(cy + Math.sin(a1 + 0.12) * outer * wobble * 1.05)}`;
    const bend = `${fmt(cx + Math.cos(a1 - 0.15) * outer * 0.9 * wobble)} ${fmt(cy + Math.sin(a1 - 0.15) * outer * 0.9 * wobble * 1.05)}`;
    d += `${i ? ' L' : 'M'}${base(a0)} Q${bend} ${tip}`;
  }
  return d + ' Z';
}

/**
 * A lock of hair or mane: a curved flame from its root at (x, y) to its tip, {@code length} long towards
 * {@code angle}, bending by {@code curl} (radians) along the way, with strands carved along it.
 */
function lock(x, y, angle, length, width, curl, tone) {
  const at = (t, side) => {
    const a = angle + curl * t;
    // Broad at the root, swelling a little, then rounding off at the tip.
    const w =
      width *
      Math.sqrt(Math.max(0, 1 - t ** 2.4)) *
      (0.85 + 0.15 * Math.sin(Math.PI * Math.min(1, t * 1.6)));
    const cx = x + Math.cos(angle + curl * t * 0.5) * length * t;
    const cy = y + Math.sin(angle + curl * t * 0.5) * length * t;
    return `${fmt(cx - Math.sin(a) * w * side)} ${fmt(cy + Math.cos(a) * w * side)}`;
  };
  // Many points along it, so its sides curve smoothly to the tip.
  const ts = Array.from({ length: 15 }, (_, i) => i / 14);
  const left = ts.map((t) => at(t, 1));
  const right = ts.map((t) => at(t, -1)).reverse();
  const strand = (k) =>
    `M${ts
      .slice(0, 12)
      .map((t) => at(t, k))
      .join(' L')}`;
  return {
    d: `M${[...left, ...right.slice(1)].join(' L')} Z`,
    tone,
    steady: true,
    grooves: [strand(0.1)],
  };
}

/** A paw at (x, y) pointing {@code angle}: a pad, four toes across its front and a claw at each. */
function paw(x, y, angle, size, tone = 0.84) {
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  const toes = [-1.5, -0.5, 0.5, 1.5].map((k) => {
    const tx = x + fx * size * 0.75 - fy * k * size * 0.42;
    const ty = y + fy * size * 0.75 + fx * k * size * 0.42;
    return dome(+fmt(tx), +fmt(ty), size * 0.3, size * 0.3, tone + 0.04);
  });
  const nails = [-1.5, -0.5, 0.5, 1.5].map((k) => {
    const bx = x + fx * size * 1.0 - fy * k * size * 0.42;
    const by = y + fy * size * 1.0 + fx * k * size * 0.42;
    return claws(bx, by, angle, 0, size * 0.35, 1)[0];
  });
  return [dome(x, y, size * 0.85, size * 0.85, tone), ...toes, ...nails];
}

export const PARTS = [
  // ---- Bodies -------------------------------------------------------------------------------------------------------
  {
    id: 'body-armour',
    width: 200,
    height: 200,
    shapes: [
      // A cape on the back, flaring out behind (up) from the shoulders in heavy folds.
      {
        d: 'M58 80 C48 70 46 52 56 40 C70 30 130 30 144 40 C154 52 152 70 142 80 C122 72 78 72 58 80 Z',
        tone: 0.66,
        shade: [
          'M100 32 C132 32 152 46 143 78 C126 72 112 70 100 70 Z',
          'M60 44 C68 50 72 60 70 74 L60 78 C52 66 52 52 60 44 Z',
        ],
        grooves: [
          'M72 40 C68 52 66 64 70 76',
          'M88 35 C86 48 86 60 88 72',
          'M112 35 C114 48 114 60 112 72',
          'M128 40 C132 52 134 64 130 76',
        ],
      },
      // Breastplate, belt and the skirt of the tabard at the front.
      {
        d: 'M70 92 C76 82 124 82 130 92 C134 108 128 122 117 130 C108 136 92 136 83 130 C72 122 66 108 70 92 Z',
        tone: 0.78,
        shade: 'M104 86 C124 88 136 102 128 120 C120 132 108 136 100 136 Z',
        grooves: [
          'M73 113 C86 119 114 119 127 113',
          'M93 119 C93 125 92 130 90 134',
          'M107 119 C107 125 108 130 110 134',
        ],
        lines: ['M84 97 C90 102 96 104 100 104 C104 104 110 102 116 97'],
        dots: [[100, 116.5, 2.2]],
      },
    ],
  },
  {
    id: 'body-robe',
    width: 200,
    height: 200,
    shapes: [
      // The hood, lowered, lying on the back.
      {
        d: 'M72 74 C70 54 84 44 100 44 C116 44 130 54 128 74 C116 82 84 82 72 74 Z',
        tone: 0.68,
        shade: 'M102 46 C120 48 130 60 127 74 C116 80 106 80 100 80 Z',
        grooves: ['M82 58 C90 52 110 52 118 58', 'M100 46 L100 64'],
      },
      // The robe over broad shoulders, falling to the front and back in deep folds.
      {
        d: 'M44 92 C40 74 58 62 80 62 C90 58 110 58 120 62 C142 62 160 74 156 92 C162 110 156 132 142 144 C126 154 74 154 58 144 C44 132 38 110 44 92 Z',
        tone: 0.76,
        shade: 'M110 60 C140 62 162 84 154 120 C148 140 128 152 100 154 C124 130 130 96 110 60 Z',
        light: 'M50 82 C56 68 68 64 78 64 L64 88 Z',
        grooves: [
          'M80 112 C80 126 78 138 74 150',
          'M100 110 L100 153',
          'M120 112 C120 126 122 138 126 150',
          'M56 100 C62 110 64 122 62 136',
          'M144 100 C138 110 136 122 138 136',
        ],
        lines: ['M76 100 C88 108 112 108 124 100'],
      },
      // A cord belt knotted at the front.
      {
        d: 'M72 118 C88 124 112 124 128 118 L128 122 C112 128 88 128 72 122 Z',
        tone: 0.7,
        dots: [[100, 124, 2.4]],
      },
    ],
  },
  {
    id: 'body-royal',
    width: 200,
    height: 200,
    shapes: [
      // A long mantle, wider than the shoulders, in heavy folds.
      {
        d: 'M44 86 C42 66 60 54 82 56 L118 56 C140 54 158 66 156 86 C162 106 156 128 142 140 C126 150 74 150 58 140 C44 128 38 106 44 86 Z',
        tone: 0.7,
        shade: 'M110 56 C142 56 162 80 154 116 C148 136 128 148 100 150 C126 126 130 90 110 56 Z',
        light: 'M50 74 C56 62 68 58 78 58 L64 80 Z',
        grooves: [
          'M58 96 C62 110 62 124 60 136',
          'M76 110 C78 124 78 136 76 146',
          'M124 110 C122 124 122 136 124 146',
          'M142 96 C138 110 138 124 140 136',
        ],
      },
      // The robe in front, between the edges of the mantle.
      {
        d: 'M82 104 C90 100 110 100 118 104 L120 140 C110 146 90 146 80 140 Z',
        tone: 0.8,
        shade: 'M102 102 L118 104 L120 140 C112 144 106 145 102 145 Z',
        grooves: ['M100 104 L100 144'],
        dots: [
          [100, 112, 1.8],
          [100, 122, 1.8],
          [100, 132, 1.8],
        ],
      },
      // The fur collar round the neck, spotted with ermine.
      {
        d: scallops(100, 84, 34, 26, 18, 3),
        tone: 0.9,
        shade: 'M104 58 C130 62 140 80 132 100 C122 110 108 112 100 112 C116 96 118 74 104 58 Z',
        dots: [
          [76, 80, 1.3],
          [84, 66, 1.3],
          [100, 61, 1.3],
          [116, 66, 1.3],
          [124, 80, 1.3],
          [118, 100, 1.3],
          [82, 100, 1.3],
          [100, 106, 1.3],
        ],
      },
    ],
  },

  // ---- Shoulders, arms and wings (the figure's right arm, mirrored for the left) ---------------------------------
  {
    id: 'pauldrons',
    width: 200,
    height: 200,
    shapes: [
      plate(52, 92, -1, 30, 26, 0.8),
      plate(62, 84, -1, 40, 30, 0.88, {
        grooves: ['M46 82 C54 74 66 72 78 74', 'M44 90 C52 84 64 82 76 84'],
        dots: [
          [50, 76, 1.4],
          [72, 70, 1.4],
        ],
      }),
      plate(148, 92, 1, 30, 26, 0.78),
      plate(138, 84, 1, 40, 30, 0.86, {
        grooves: ['M154 82 C146 74 134 72 122 74', 'M156 90 C148 84 136 82 124 84'],
        dots: [
          [150, 76, 1.4],
          [128, 70, 1.4],
        ],
      }),
    ],
  },
  {
    id: 'arm-plate-forward',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M42 98 C46 92 56 92 58 100 L59 110 C59 116 50 118 46 112 L42 106 C41 102 41 100 42 98 Z',
        tone: 0.74,
        shade: 'M52 96 C58 100 59 108 57 114 C53 118 49 116 47 112 Z',
        grooves: ['M42 106 C46 104 52 104 58 106'],
      },
      {
        d: 'M46 108 C50 104 58 104 61 108 L67 118 C69 124 61 128 56 125 L47 116 C45 114 45 111 46 108 Z',
        tone: 0.8,
        shade: 'M59 108 C65 112 69 120 65 125 C61 127 57 125 55 122 Z',
        grooves: ['M49 113 C53 110 58 111 61 114'],
      },
      fist(62, 120),
    ],
  },
  {
    id: 'arm-plate-in',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M44 96 C48 90 58 90 60 98 L60 110 C60 116 50 118 46 112 L43 104 C42 100 42 98 44 96 Z',
        tone: 0.74,
        shade: 'M54 94 C60 98 61 108 58 114 C54 118 50 116 48 112 Z',
        grooves: ['M43 105 C47 103 53 103 59 105'],
      },
      {
        d: 'M48 108 C52 104 60 104 64 108 L84 116 C88 118 88 126 84 128 L56 122 C50 120 46 114 48 108 Z',
        tone: 0.8,
        shade: 'M62 108 L84 116 C88 118 88 126 84 128 L70 125 C74 120 72 112 62 108 Z',
        grooves: ['M60 108 C58 112 58 118 60 122', 'M72 112 C70 116 70 120 72 124'],
      },
      fist(90, 123),
    ],
  },
  {
    id: 'arm-sleeve-forward',
    width: 200,
    height: 200,
    shapes: [
      // A wide sleeve from the shoulder, its bell opening to the front.
      {
        d: 'M38 94 C40 80 60 78 66 90 L74 118 C77 128 68 136 57 136 C46 136 37 128 38 118 Z',
        tone: 0.74,
        shade: 'M56 82 C66 88 72 104 74 118 C76 128 70 134 60 136 C66 118 66 100 56 82 Z',
        grooves: ['M42 100 C48 106 60 106 68 100', 'M40 114 C48 120 64 120 72 114'],
      },
      { d: 'M42 128 C44 121 70 121 72 128 C70 135 44 135 42 128 Z', tone: 0.32 },
      hand(57, 132),
    ],
  },
  {
    id: 'arm-sleeve-in',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M38 94 C40 80 60 78 66 90 L70 104 C71 112 60 117 50 112 L42 104 C38 100 37 96 38 94 Z',
        tone: 0.74,
        shade: 'M56 82 C66 88 70 98 70 106 C70 112 64 115 58 115 C62 104 62 94 56 82 Z',
        grooves: ['M40 100 C48 104 60 104 68 100'],
      },
      // The forearm's sleeve, folded in to the front of the body.
      {
        d: 'M44 106 C52 96 66 98 74 104 L94 113 C100 117 99 128 91 132 L62 128 C50 126 42 116 44 106 Z',
        tone: 0.78,
        shade: 'M72 104 L94 113 C100 117 99 128 91 132 L78 130 C82 120 80 110 72 104 Z',
        grooves: ['M58 106 C56 112 56 120 60 126', 'M74 110 C72 116 72 122 74 128'],
      },
      { d: 'M86 117 C92 113 100 118 97 126 C95 132 86 132 84 126 Z', tone: 0.32 },
      hand(94, 124),
    ],
  },
  {
    id: 'wing',
    width: 200,
    height: 200,
    shapes: [
      // Primaries, the long flight feathers.
      {
        d: 'M80 84 C60 62 36 40 10 28 C4 40 6 54 12 62 C4 70 4 82 12 88 C6 98 10 108 22 110 C36 106 56 100 76 94 Z',
        tone: 0.72,
        shade: 'M76 94 C56 100 36 106 22 110 C10 108 6 98 12 88 C30 92 54 92 76 88 Z',
        grooves: [
          'M70 82 C50 64 30 46 12 34',
          'M70 86 C48 72 28 60 10 56',
          'M72 88 C50 82 30 76 10 76',
          'M72 90 C52 90 32 92 12 96',
          'M74 92 C56 96 38 102 20 106',
        ],
      },
      // Secondaries.
      {
        d: 'M82 82 C68 68 50 56 32 50 C28 58 30 68 34 72 C28 80 30 90 38 94 C52 94 66 92 78 90 Z',
        tone: 0.8,
        shade: 'M78 90 C66 92 52 94 38 94 C32 90 30 84 32 78 C46 84 62 86 78 86 Z',
        grooves: [
          'M74 82 C62 72 48 62 34 56',
          'M76 86 C62 80 48 74 34 72',
          'M76 88 C64 88 50 88 36 88',
        ],
      },
      // Coverts, small feathers over the wing's root.
      {
        d: 'M84 80 C76 70 64 64 52 62 C50 70 54 78 58 82 C56 88 60 92 66 92 C72 90 78 88 82 86 Z',
        tone: 0.88,
        shade: 'M82 86 C76 89 70 91 66 92 C62 91 59 88 59 84 C66 86 74 86 82 84 Z',
        grooves: ['M76 78 C70 72 62 68 54 66', 'M78 82 C70 78 62 76 56 76'],
      },
    ],
  },

  // ---- Heads (60 by 60, centered) -------------------------------------------------------------------------------------
  {
    id: 'helm-visor',
    width: 60,
    height: 60,
    shapes: [
      {
        d: 'M30 8 C42 8 48 18 48 31 C48 43 41 52 30 52 C19 52 12 43 12 31 C12 18 18 8 30 8 Z',
        tone: 0.88,
        shade: 'M33 10 C44 14 48 26 45 39 C42 48 35 52 30 52 C37 42 38 26 33 10 Z',
        light: 'M18 18 C21 13 25 11 28 11 L23 25 Z',
        grooves: ['M30 10 L30 42', 'M15 38 C22 43 38 43 45 38'],
        lines: ['M19 45 L27 46', 'M33 46 L41 45'],
        dots: [
          [18, 36, 1.2],
          [42, 36, 1.2],
        ],
      },
    ],
  },
  {
    id: 'helm-great',
    width: 60,
    height: 60,
    shapes: [
      {
        d: 'M13 14 C14 8 46 8 47 14 L49 44 C49 53 11 53 11 44 Z',
        tone: 0.86,
        shade: 'M32 9 C42 9 47 12 47 16 L49 44 C49 50 40 53 30 53 C38 44 38 24 32 9 Z',
        light: 'M17 14 C20 11 25 10 28 10 L22 24 Z',
        grooves: ['M17 16 C23 12 37 12 43 16 L44 40 C37 44 23 44 16 40 Z', 'M30 13 L30 43'],
        dots: [
          [14, 20, 1.1],
          [14, 32, 1.1],
          [46, 20, 1.1],
          [46, 32, 1.1],
        ],
      },
      // The eye slit and breaths along the front edge.
      { d: 'M14 46 L46 46 L46 49 L14 49 Z', tone: 0.3, steady: true },
    ],
  },
  {
    id: 'hood',
    width: 60,
    height: 60,
    shapes: [
      {
        d: 'M30 3 C36 12 49 18 49 34 C49 46 41 55 30 55 C19 55 11 46 11 34 C11 18 24 12 30 3 Z',
        tone: 0.74,
        shade: 'M32 6 C40 14 49 20 48 36 C47 48 40 55 30 55 C40 44 40 22 32 6 Z',
        light: 'M17 26 C19 18 24 12 28 9 L24 30 Z',
        grooves: [
          'M30 6 C28 20 28 32 30 42',
          'M20 22 C17 32 18 42 22 49',
          'M40 22 C43 32 42 42 38 49',
        ],
      },
      // The face, deep in the hood's shadow.
      { d: 'M21 45 C24 41 36 41 39 45 C38 51 34 55 30 55 C26 55 22 51 21 45 Z', tone: 0.34 },
    ],
  },
  {
    id: 'head-tonsure',
    width: 60,
    height: 60,
    shapes: [
      dome(13.5, 32, 3.5, 5, 0.8),
      dome(46.5, 32, 3.5, 5, 0.78),
      {
        ...dome(30, 30, 16, 18, 0.62),
        grooves: [
          'M18 20 C20 16 24 13 28 12',
          'M42 20 C40 16 36 13 32 12',
          'M16 34 C16 40 18 44 22 47',
          'M44 34 C44 40 42 44 38 47',
        ],
      },
      dome(30, 27, 10, 11, 0.9),
      dome(30, 47.5, 3, 3.5, 0.84),
    ],
  },
  {
    id: 'head-crown',
    width: 60,
    height: 60,
    shapes: [
      {
        ...dome(30, 30, 16, 18, 0.64),
        grooves: [
          'M20 18 C24 14 28 13 30 13',
          'M40 18 C36 14 32 13 30 13',
          'M15 32 C15 40 18 46 23 49',
          'M45 32 C45 40 42 46 37 49',
        ],
      },
      // The crown: a band with points rising round it, seen from above.
      {
        d: 'M30 13 C40 13 46 20 46 29 C46 38 40 45 30 45 C20 45 14 38 14 29 C14 20 20 13 30 13 Z M30 18 C24 18 19 23 19 29 C19 36 24 40 30 40 C36 40 41 36 41 29 C41 23 36 18 30 18 Z',
        tone: 0.92,
        steady: true,
        evenodd: true,
      },
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const a = (i / 8) * Math.PI * 2;
        return dome(30 + Math.cos(a) * 16, 29 + Math.sin(a) * 14, 2.6, 2.6, 0.95);
      }),
      dome(30, 29, 10, 10, 0.66, { grooves: ['M24 24 C27 21 33 21 36 24'] }),
    ],
  },
  {
    id: 'head-long-hair',
    width: 60,
    height: 60,
    shapes: [
      // Hair falling down the back.
      {
        d: 'M14 26 C10 12 20 2 30 2 C40 2 50 12 46 26 C40 22 20 22 14 26 Z',
        tone: 0.68,
        grooves: ['M22 6 C20 12 20 18 22 24', 'M30 3 L30 22', 'M38 6 C40 12 40 18 38 24'],
      },
      {
        ...dome(30, 30, 16, 19, 0.82),
        grooves: [
          'M30 12 C26 22 24 34 26 46',
          'M30 12 C34 22 36 34 34 46',
          'M22 16 C18 24 17 34 20 44',
          'M38 16 C42 24 43 34 40 44',
        ],
      },
      // A circlet across the brow.
      {
        d: 'M15 36 C20 44 40 44 45 36 L45 39 C40 47 20 47 15 39 Z',
        tone: 0.94,
        dots: [[30, 43, 1.6]],
      },
    ],
  },
  {
    id: 'neck-stump',
    width: 30,
    height: 30,
    shapes: [
      // The neck where the head broke off: a rough, uneven break.
      {
        d: 'M6 15 L8 9 L12 7 L15 9 L19 6 L23 9 L24 14 L22 19 L24 22 L18 24 L14 22 L10 24 L7 20 Z',
        tone: 0.72,
        shade: 'M15 9 L19 6 L23 9 L24 14 L22 19 L24 22 L18 24 L14 22 Z',
        light: 'M8 9 L12 7 L14 12 L9 14 Z',
      },
    ],
  },

  // ---- Busts and giant faces ------------------------------------------------------------------------------------------
  {
    id: 'bust-toga',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M26 100 C22 80 42 66 68 64 C82 62 118 62 132 64 C158 66 178 80 174 100 C178 118 166 134 148 140 C128 146 72 146 52 140 C34 134 22 118 26 100 Z',
        tone: 0.82,
        shade: 'M120 62 C156 64 180 84 172 112 C166 132 146 142 120 144 C138 120 140 90 120 62 Z',
        light: 'M34 86 C42 72 56 66 70 66 L52 96 Z',
        grooves: ['M64 118 C76 112 88 110 98 112', 'M40 110 C46 116 52 122 56 130'],
      },
      // The toga over the left shoulder, falling across the chest in folds.
      {
        d: 'M118 62 C148 62 176 80 174 102 C172 124 152 138 122 142 C104 142 92 138 84 130 C104 122 118 104 118 62 Z',
        tone: 0.74,
        shade: 'M140 66 C166 76 178 96 172 116 C166 132 148 140 126 142 C150 124 154 96 140 66 Z',
        grooves: [
          'M128 66 C132 90 124 112 100 132',
          'M142 70 C148 96 140 118 116 138',
          'M158 80 C162 104 152 124 134 138',
        ],
      },
    ],
  },
  {
    id: 'bust-armour',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M26 100 C22 80 42 66 68 64 C82 62 118 62 132 64 C158 66 178 80 174 100 C178 118 166 134 148 140 C128 146 72 146 52 140 C34 134 22 118 26 100 Z',
        tone: 0.8,
        shade: 'M120 62 C156 64 180 84 172 112 C166 132 146 142 120 144 C138 120 140 90 120 62 Z',
        grooves: ['M100 104 L100 142', 'M62 112 C76 122 124 122 138 112'],
        dots: [[100, 130, 2.4]],
      },
      plate(44, 96, -1, 46, 40, 0.86, {
        grooves: ['M30 94 C40 84 54 82 66 86'],
        dots: [
          [36, 88, 1.6],
          [58, 80, 1.6],
        ],
      }),
      plate(156, 96, 1, 46, 40, 0.84, {
        grooves: ['M170 94 C160 84 146 82 134 86'],
        dots: [
          [164, 88, 1.6],
          [142, 80, 1.6],
        ],
      }),
      // The gorget round the neck.
      {
        d: 'M68 88 C74 72 126 72 132 88 C128 104 72 104 68 88 Z',
        tone: 0.88,
        grooves: ['M72 92 C82 100 118 100 128 92'],
      },
    ],
  },
  {
    id: 'bust-curls',
    width: 100,
    height: 100,
    shapes: [
      dome(18, 56, 5, 8, 0.78),
      dome(82, 56, 5, 8, 0.76),
      {
        ...dome(50, 50, 31, 36, 0.84),
        grooves: ['M34 78 C42 82 58 82 66 78'],
      },
      ...curls(
        50,
        46,
        [
          [27, 31, 15, 6.2],
          [17, 20, 10, 5.6],
          [7, 8, 4, 5],
        ],
        0.75,
      ),
      dome(50, 84, 4.5, 6, 0.9),
    ],
  },
  {
    id: 'bust-bearded',
    width: 100,
    height: 100,
    shapes: [
      dome(20, 46, 5, 8, 0.78),
      dome(80, 46, 5, 8, 0.76),
      {
        ...dome(50, 44, 29, 31, 0.82),
        grooves: [
          'M30 30 C36 22 44 18 50 17',
          'M70 30 C64 22 56 18 50 17',
          'M32 56 C40 60 60 60 68 56',
        ],
      },
      // The beard, falling over the chest at the front.
      {
        d: 'M24 58 C26 80 38 96 50 98 C62 96 74 80 76 58 C66 68 34 68 24 58 Z',
        tone: 0.72,
        shade: 'M52 66 C64 66 74 62 76 58 C74 80 62 96 50 98 C56 86 56 74 52 66 Z',
        grooves: [
          'M34 68 C36 78 40 86 44 92',
          'M44 70 C45 80 46 88 48 96',
          'M56 70 C55 80 54 88 52 96',
          'M66 68 C64 78 60 86 56 92',
        ],
      },
      { d: 'M36 66 C42 61 58 61 64 66 C58 71 42 71 36 66 Z', tone: 0.78, lines: ['M50 62 L50 70'] },
      dome(50, 61, 4.5, 5.5, 0.9),
    ],
  },
  {
    id: 'giant-face',
    width: 200,
    height: 200,
    shapes: [
      // Waves of hair round the brow.
      {
        d: 'M100 8 C152 8 184 44 182 96 L172 96 C166 58 138 34 100 34 C62 34 34 58 28 96 L18 96 C16 44 48 8 100 8 Z',
        tone: 0.72,
        shade: 'M120 10 C158 18 184 48 182 96 L172 96 C168 62 150 40 120 34 Z',
        grooves: [
          'M30 70 C40 44 64 26 92 22',
          'M44 50 C60 32 84 24 108 24',
          'M170 70 C160 44 136 26 108 22',
          'M24 88 C26 64 40 40 62 26',
        ],
      },
      ...face(100, 108, 1),
    ],
  },
  {
    id: 'giant-face-hooded',
    width: 200,
    height: 200,
    shapes: [
      // The hood, its deep opening in shadow, and the face inside.
      {
        d: 'M100 4 C158 4 194 52 192 108 C190 162 152 196 100 198 C48 196 10 162 8 108 C6 52 42 4 100 4 Z',
        tone: 0.68,
        shade: 'M118 6 C166 16 194 58 190 116 C186 164 150 194 104 198 C150 166 162 70 118 6 Z',
        light: 'M30 48 C46 22 70 10 92 8 L60 52 Z',
        grooves: [
          'M100 8 C96 20 96 26 100 30',
          'M40 40 C30 70 28 110 36 150',
          'M160 40 C170 70 172 110 164 150',
          'M24 100 C26 140 46 172 78 190',
          'M176 100 C174 140 154 172 122 190',
        ],
      },
      {
        d: 'M100 26 C148 26 174 64 172 108 C170 152 140 184 100 188 C60 184 30 152 28 108 C26 64 52 26 100 26 Z',
        tone: 0.36,
      },
      ...face(100, 116, 0.82, 0.8),
      // The hood's shadow across the brow.
      { d: 'M46 86 C54 54 80 40 100 40 C120 40 146 54 154 86 C128 66 72 66 46 86 Z', tone: 0.5 },
    ],
  },
  {
    id: 'face-crown',
    width: 200,
    height: 200,
    shapes: [
      // A crown across the brow of a giant face, its points towards the back.
      ...[-3, -2, -1, 0, 1, 2, 3].map((i) => {
        const a = -Math.PI / 2 + i * 0.32;
        const bx = 100 + Math.cos(a) * 66;
        const by = 104 + Math.sin(a) * 62;
        const tx = 100 + Math.cos(a) * 84;
        const ty = 104 + Math.sin(a) * 80;
        const side = 9;
        const nx = -Math.sin(a) * side;
        const ny = Math.cos(a) * side;
        return {
          d: `M${(bx - nx).toFixed(1)} ${(by - ny).toFixed(1)} L${tx.toFixed(1)} ${ty.toFixed(1)} L${(bx + nx).toFixed(1)} ${(by + ny).toFixed(1)} Z`,
          tone: 0.92,
          dots: [[+tx.toFixed(1), +ty.toFixed(1), 2.2]],
        };
      }),
      {
        d: 'M34 74 C52 36 148 36 166 74 L158 82 C140 50 60 50 42 82 Z',
        tone: 0.94,
        dots: [
          [100, 46, 3],
          [70, 52, 2],
          [130, 52, 2],
        ],
      },
    ],
  },

  // ---- Broken pieces, lying on their own --------------------------------------------------------------------------
  {
    id: 'piece-hand',
    width: 100,
    height: 100,
    shapes: [
      // The thumb, spread out to the side.
      {
        d: 'M32 62 C24 60 14 52 11 45 C10 40 15 37 20 40 C26 44 31 49 34 54 Z',
        tone: 0.8,
        grooves: ['M18 42 C20 44 22 46 24 47'],
      },
      ...[
        [36, 18],
        [46, 10],
        [56, 12],
        [65, 22],
      ].map(([x, top]) => ({
        d: `M${x - 5} 44 L${x - 5} ${top + 6} C${x - 5} ${top - 1} ${x + 5} ${top - 1} ${x + 5} ${top + 6} L${x + 5} 44 Z`,
        tone: 0.84,
        shade: `M${x + 1} ${top} L${x + 5} ${top + 6} L${x + 5} 44 L${x + 1} 44 Z`,
        lines: [
          `M${x - 4} ${top + 14} L${x + 4} ${top + 14}`,
          `M${x - 4} ${top + 25} L${x + 4} ${top + 25}`,
        ],
      })),
      {
        d: 'M30 52 C28 42 34 38 50 38 C66 38 72 44 70 56 L68 74 C66 82 58 86 50 86 C42 86 34 82 32 74 Z',
        tone: 0.82,
        shade: 'M56 38 C68 40 72 48 70 58 L68 74 C66 82 58 86 52 86 C60 74 62 54 56 38 Z',
        grooves: ['M36 52 C44 56 56 56 64 52', 'M40 66 C46 70 54 70 60 66'],
      },
      // The broken wrist.
      { d: 'M36 80 L41 89 L47 84 L53 91 L59 85 L65 88 L64 79 C56 84 44 84 36 80 Z', tone: 0.58 },
    ],
  },
  {
    id: 'piece-foot',
    width: 100,
    height: 100,
    shapes: [
      {
        d: 'M32 32 C30 18 40 10 52 10 C66 10 72 22 70 36 L68 70 C68 86 60 94 50 94 C40 94 32 86 32 70 Z',
        tone: 0.84,
        shade: 'M58 10 C70 14 72 26 70 36 L68 70 C68 86 60 94 52 94 C62 76 64 34 58 10 Z',
        light: 'M36 26 C38 16 44 12 50 12 L42 34 Z',
      },
      ...[
        [36, 15, 4.5],
        [44, 11, 5],
        [53, 10, 5.5],
        [62, 13, 5],
        [68, 19, 4.2],
      ].map(([x, y, r]) => dome(x, y, r, r * 1.1, 0.88)),
      // The ankle, broken off: the rough end of the leg, seen from above.
      {
        d: 'M37 66 L44 59 L50 63 L57 57 L64 65 L60 77 L49 80 L40 76 Z',
        tone: 0.6,
        shade: 'M57 57 L64 65 L60 77 L49 80 Z',
        lines: ['M45 64 L50 70 L56 66'],
      },
    ],
  },
  {
    id: 'piece-forearm',
    width: 60,
    height: 120,
    shapes: [
      {
        d: 'M17 10 L43 10 L45 86 C45 92 15 92 15 86 Z',
        tone: 0.8,
        shade: 'M32 10 L43 10 L45 86 C45 90 40 92 34 92 C38 66 38 34 32 10 Z',
        grooves: ['M18 50 C26 53 34 53 42 50'],
      },
      // The elbow, broken off.
      {
        d: 'M17 10 L22 3 L29 9 L35 2 L43 9 L42 16 C35 18 25 18 18 16 Z',
        tone: 0.58,
        lines: ['M25 9 L30 13 L36 8'],
      },
      {
        d: 'M16 92 C16 84 44 84 44 92 L44 108 C44 117 16 117 16 108 Z',
        tone: 0.84,
        shade: 'M32 85 C40 85 44 88 44 92 L44 108 C44 114 38 117 32 117 Z',
        lines: [
          'M17 100 L43 100',
          'M17 107 L43 107',
          'M24 92 L24 115',
          'M31 92 L31 116',
          'M38 92 L38 115',
        ],
      },
    ],
  },
  {
    id: 'piece-chunk',
    width: 40,
    height: 40,
    shapes: [
      {
        d: 'M5 22 L10 9 L22 5 L34 11 L36 25 L27 35 L12 34 Z',
        tone: 0.78,
        shade: 'M22 20 L34 11 L36 25 L27 35 Z',
        light: 'M10 9 L22 5 L22 20 Z',
        lines: ['M10 9 L22 20 L34 11', 'M22 20 L27 35'],
      },
    ],
  },

  // ---- Beasts -----------------------------------------------------------------------------------------------------
  {
    id: 'lion-body',
    width: 200,
    height: 200,
    shapes: [
      // Hind legs folded alongside the body, tapering to the ankle, their paws forward.
      tube(
        [
          [68, 70],
          [63, 88],
          [63, 102],
        ],
        10,
        5.5,
        { tone: 0.76 },
      ),
      tube(
        [
          [132, 70],
          [137, 88],
          [137, 102],
        ],
        10,
        5.5,
        { tone: 0.74, shadeSide: -1 },
      ),
      ...paw(63, 106, Math.PI / 2, 7, 0.8),
      ...paw(137, 106, Math.PI / 2, 7, 0.78),
      // The haunches, bulging either side of the hips.
      dome(76, 64, 15, 21, 0.8, { hatch: furField(60, 42, 92, 86, 6, 1.9, 4) }),
      dome(124, 64, 15, 21, 0.78, { hatch: furField(108, 42, 140, 86, 6, 1.2, 4) }),
      // Forelegs stretched out ahead, muscled at the elbow, ending in broad paws.
      tube(
        [
          [78, 122],
          [78, 148],
          [80, 168],
        ],
        11,
        7.5,
        { tone: 0.8 },
      ),
      tube(
        [
          [122, 122],
          [122, 148],
          [120, 168],
        ],
        11,
        7.5,
        { tone: 0.78, shadeSide: -1 },
      ),
      ...paw(80, 172, Math.PI / 2, 10, 0.84),
      ...paw(120, 172, Math.PI / 2, 10, 0.82),
      // The body: hips at the back, a waist, the chest under the mane, the spine and ribs carved soft.
      {
        d: 'M100 26 C116 26 128 36 130 52 C132 64 127 76 127 88 C127 100 134 112 132 126 C130 138 118 146 100 146 C82 146 70 138 68 126 C66 112 73 100 73 88 C73 76 68 64 70 52 C72 36 84 26 100 26 Z',
        tone: 0.82,
        shade:
          'M106 28 C122 32 130 46 130 58 C128 76 126 92 132 118 C132 134 120 144 104 146 C118 116 118 60 106 28 Z',
        light: [
          'M76 46 C80 36 88 30 96 29 L86 60 Z',
          'M94 32 C96 50 96 80 95 106 L90 100 C90 76 90 50 94 32 Z',
        ],
        grooves: [
          'M100 32 C99 52 99 80 100 108',
          'M80 92 C86 96 92 98 95 98',
          'M79 102 C85 106 91 108 94 108',
          'M120 92 C114 96 108 98 105 98',
          'M121 102 C115 106 109 108 106 108',
        ],
        hatch: furField(66, 28, 134, 146, 8, 1.57, 4),
      },
    ],
  },
  {
    id: 'lion-head',
    width: 100,
    height: 100,
    shapes: [
      // The back of the mane, draping over the shoulders and down the back.
      ...Array.from({ length: 9 }, (_, i) => {
        const a = Math.PI * (1.1 + (i / 8) * 0.8);
        return lock(
          50 + Math.cos(a) * 16,
          46 + Math.sin(a) * 14,
          a,
          34,
          9,
          i % 2 ? 1.1 : -1.1,
          0.76,
        );
      }),
      // The outer row all round, then a shorter one inside it.
      ...Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2 + 0.2;
        return lock(
          50 + Math.cos(a) * 18,
          52 + Math.sin(a) * 19,
          a,
          26,
          8,
          i % 2 ? 1.2 : -1.2,
          0.8,
        );
      }),
      ...Array.from({ length: 13 }, (_, i) => {
        const a = (i / 13) * Math.PI * 2;
        return lock(
          50 + Math.cos(a) * 17,
          52 + Math.sin(a) * 18,
          a,
          17,
          6.5,
          i % 2 ? -1.3 : 1.3,
          0.84,
        );
      }),
      // Rounded ears, tucked into the mane.
      dome(33, 34, 6.5, 6, 0.8, { grooves: ['M30 33 C32 31 35 31 36 33'] }),
      dome(67, 34, 6.5, 6, 0.78, { grooves: ['M64 33 C65 31 68 31 70 33'] }),
      // The face in one piece: the brow ridges, the nose's bridge and the cheeks carved into it.
      {
        d: 'M50 30 C62 30 70 38 70 50 C72 58 70 66 64 72 C60 80 56 86 50 88 C44 86 40 80 36 72 C30 66 28 58 30 50 C30 38 38 30 50 30 Z',
        tone: 0.86,
        shade: [
          'M56 32 C66 36 72 46 70 58 C68 68 62 78 54 86 C60 70 62 48 56 32 Z',
          // Deep eye sockets under the brows, and hollows under the cheekbones.
          'M33 52 C36 48 45 48 48 52 C46 59 37 59 33 52 Z',
          'M52 52 C55 48 64 48 67 52 C63 59 54 59 52 52 Z',
          'M35 52 C38 50 44 50 46 52 C44 56 38 56 35 52 Z',
          'M54 52 C56 50 62 50 65 52 C62 56 56 56 54 52 Z',
          'M34 64 C37 70 41 73 44 74 L40 76 C36 72 34 68 34 64 Z',
          'M66 64 C63 70 59 73 56 74 L60 76 C64 72 66 68 66 64 Z',
        ],
        light: [
          'M36 40 C40 34 46 32 50 32 L44 46 Z',
          // The brows and the bridge of the nose catch the light.
          'M35 47 C39 44 45 44 47 47 C43 46 39 46 35 47 Z',
          'M47 54 C48 58 48 62 47 65 C46 62 46 58 47 54 Z',
        ],
        grooves: [
          'M35 49 C39 45 45 45 48 49',
          'M52 49 C55 45 61 45 65 49',
          'M46 51 C45 58 44 63 43 67',
          'M54 51 C55 58 56 63 57 67',
          'M33 62 C35 68 39 72 43 74',
          'M67 62 C65 68 61 72 57 74',
        ],
      },
      { d: 'M36 54 C39 51 44 51 46 54 C43 56 39 56 36 54 Z', tone: 0.42, steady: true, thin: true },
      { d: 'M54 54 C56 51 61 51 64 54 C61 56 57 56 54 54 Z', tone: 0.42, steady: true, thin: true },
      // The muzzle, the nose's pad on it, and the chin.
      {
        d: 'M37 73 C39 66 46 66 50 70 C54 66 61 66 63 73 C63 81 57 85 50 83 C43 85 37 81 37 73 Z',
        tone: 0.9,
        shade: 'M52 70 C56 67 62 68 63 73 C63 80 58 84 52 83 Z',
        light: 'M39 72 C40 68 45 68 47 70 L42 76 Z',
        grooves: ['M50 71 L50 79', 'M44 81 C47 83 53 83 56 81'],
        dots: [
          [41, 74, 0.6],
          [43, 77, 0.6],
          [45, 74, 0.6],
          [55, 74, 0.6],
          [57, 77, 0.6],
          [59, 74, 0.6],
        ],
      },
      { d: 'M43 66 C46 63 54 63 57 66 L53 71 L47 71 Z', tone: 0.55, thin: true },
      lock(50, 87, Math.PI / 2, 9, 5, 0.3, 0.76),
    ],
  },
  {
    id: 'lion-tail',
    width: 200,
    height: 200,
    shapes: [
      // From the rump round the flank, ending in a tuft beside the hind paw.
      tube(
        [
          [100, 32],
          [114, 22],
          [136, 26],
          [148, 46],
          [150, 74],
          [146, 98],
        ],
        4.2,
        3,
        { tone: 0.78 },
      ),
      dome(146, 104, 5.5, 8.5, 0.72, { hatch: furField(140, 96, 152, 112, 2.5, 1.6, 4) }),
    ],
  },
  {
    id: 'gargoyle-body',
    width: 200,
    height: 200,
    shapes: [
      // The tail, curled round the left foot.
      tube(
        [
          [100, 46],
          [86, 34],
          [64, 36],
          [52, 52],
          [54, 74],
        ],
        5,
        2.2,
        { tone: 0.76, tip: true },
      ),
      // Crouched hind legs: thighs either side, feet forward and out, clawed.
      dome(74, 74, 15, 19, 0.78),
      dome(126, 74, 15, 19, 0.76),
      tube(
        [
          [72, 84],
          [66, 96],
          [62, 104],
        ],
        8,
        7,
        { tone: 0.8 },
      ),
      tube(
        [
          [128, 84],
          [134, 96],
          [138, 104],
        ],
        8,
        7,
        { tone: 0.78, shadeSide: -1 },
      ),
      ...claws(61, 109, 1.9, 5, 11),
      ...claws(139, 109, 1.25, 5, 11),
      // The hunched back: shoulder blades, a ridged spine.
      {
        d: 'M100 40 C118 40 132 54 132 74 C132 94 124 110 112 118 C106 122 94 122 88 118 C76 110 68 94 68 74 C68 54 82 40 100 40 Z',
        tone: 0.8,
        shade: 'M106 41 C124 46 134 60 132 78 C130 98 120 114 106 120 C120 98 122 62 106 41 Z',
        light: 'M74 62 C78 50 86 44 94 42 L82 72 Z',
        grooves: [
          'M84 70 C80 80 80 92 86 100',
          'M116 70 C120 80 120 92 114 100',
          // A ridge of spines down the back.
          ...[52, 62, 72, 83, 94, 104].map((y, i) => {
            const h = 2.4 + Math.min(i, 3) * 0.6;
            return `M${100 - h} ${y + h} L100 ${y - h} L${100 + h} ${y + h}`;
          }),
        ],
        hatch: scaleField(66, 38, 134, 122, 6),
      },
      // Arms reaching down to the ledge in front, bent at the elbow, the claws gripping.
      tube(
        [
          [80, 104],
          [70, 124],
          [78, 144],
        ],
        7.5,
        5.5,
        { tone: 0.82 },
      ),
      tube(
        [
          [120, 104],
          [130, 124],
          [122, 144],
        ],
        7.5,
        5.5,
        { tone: 0.8, shadeSide: -1 },
      ),
      dome(79, 148, 7, 6, 0.84),
      dome(121, 148, 7, 6, 0.82),
      ...claws(79, 152, 1.57, 4.5, 10),
      ...claws(121, 152, 1.57, 4.5, 10),
    ],
  },
  {
    id: 'gargoyle-head',
    width: 60,
    height: 60,
    shapes: [
      // Horns curling back, ears pointing out.
      tube(
        [
          [22, 22],
          [16, 12],
          [18, 3],
          [24, 2],
        ],
        3.2,
        1,
        { tone: 0.72, tip: true, bands: 3 },
      ),
      tube(
        [
          [38, 22],
          [44, 12],
          [42, 3],
          [36, 2],
        ],
        3.2,
        1,
        { tone: 0.7, tip: true, bands: 3, shadeSide: -1 },
      ),
      { d: 'M17 30 L3 24 L16 36 Z', tone: 0.8 },
      { d: 'M43 30 L57 24 L44 36 Z', tone: 0.78 },
      {
        ...dome(30, 33, 14, 15, 0.82),
        // A scowl: brows slanting down to the middle over slit eyes.
        grooves: ['M18 28 L28 33', 'M42 28 L32 33'],
        lines: ['M21 34 L27 36', 'M39 34 L33 36'],
        hatch: scaleField(16, 18, 44, 48, 4),
      },
      // A broad snout, fangs over the lip.
      {
        d: 'M21 40 C22 50 26 57 30 57 C34 57 38 50 39 40 C35 44 25 44 21 40 Z',
        tone: 0.86,
        lines: ['M25 50 L26 55', 'M35 50 L34 55', 'M27 54 L33 54'],
        dots: [
          [27, 46, 1],
          [33, 46, 1],
        ],
      },
    ],
  },
  {
    id: 'bat-wing',
    width: 200,
    height: 200,
    shapes: [
      // The membrane, scalloped between the finger tips.
      {
        d: 'M82 80 L62 60 L44 46 L10 26 Q24 44 12 58 Q28 70 24 92 Q52 82 78 98 Z',
        tone: 0.72,
        shade: 'M44 46 L12 58 Q28 70 24 92 Q52 82 78 98 L82 80 Z',
        hatch: [
          'M40 50 Q30 60 20 62',
          'M46 56 Q40 72 30 84',
          'M56 66 Q56 80 52 88',
          'M30 38 Q22 44 16 46',
        ],
      },
      // Finger bones from the wrist, and the arm bone along the front edge.
      tube(
        [
          [44, 46],
          [26, 34],
          [10, 26],
        ],
        2.4,
        1.1,
        { tone: 0.86 },
      ),
      tube(
        [
          [44, 46],
          [28, 52],
          [12, 58],
        ],
        2.4,
        1.1,
        { tone: 0.86 },
      ),
      tube(
        [
          [44, 46],
          [34, 70],
          [24, 92],
        ],
        2.4,
        1.1,
        { tone: 0.86 },
      ),
      tube(
        [
          [84, 84],
          [62, 60],
          [44, 46],
        ],
        5,
        3,
        { tone: 0.84 },
      ),
      ...claws(44, 46, -2.4, 0, 8, 1),
    ],
  },
  {
    id: 'dragon-body',
    width: 200,
    height: 200,
    shapes: [
      // Hind legs bent out and back, forelegs bent out and forward, all clawed.
      tube(
        [
          [84, 62],
          [62, 64],
          [56, 46],
        ],
        8.5,
        6,
        { tone: 0.78 },
      ),
      tube(
        [
          [116, 62],
          [138, 64],
          [144, 46],
        ],
        8.5,
        6,
        { tone: 0.76, shadeSide: -1 },
      ),
      ...claws(55, 41, -1.75, 4.5, 11),
      ...claws(145, 41, -1.4, 4.5, 11),
      tube(
        [
          [86, 110],
          [64, 116],
          [58, 136],
        ],
        8,
        6,
        { tone: 0.8 },
      ),
      tube(
        [
          [114, 110],
          [136, 116],
          [142, 136],
        ],
        8,
        6,
        { tone: 0.78, shadeSide: -1 },
      ),
      ...claws(57, 141, 1.75, 4.5, 11),
      ...claws(143, 141, 1.4, 4.5, 11),
      // The neck, curving to the head in front.
      tube(
        [
          [100, 124],
          [96, 138],
          [102, 152],
        ],
        11,
        8,
        { tone: 0.82, bands: 3 },
      ),
      // Muscle over the hips and shoulders, where the legs join.
      dome(88, 60, 12, 14, 0.78),
      dome(112, 60, 12, 14, 0.76),
      dome(86, 110, 14, 15, 0.8),
      dome(114, 110, 14, 15, 0.78),
      {
        d: 'M100 40 C110 40 115 48 115 60 C115 74 117 88 121 102 C125 118 117 132 100 136 C83 132 75 118 79 102 C83 88 85 74 85 60 C85 48 90 40 100 40 Z',
        tone: 0.82,
        shade:
          'M104 41 C116 44 120 54 120 66 C120 82 124 98 122 114 C120 128 110 135 102 136 C112 114 112 64 104 41 Z',
        light: 'M84 56 C86 48 92 43 96 42 L90 70 Z',
        hatch: scaleField(76, 38, 124, 138, 7),
        // A ridge of spines down the back, largest over the shoulders.
        grooves: [48, 58, 68, 78, 88, 98, 108, 118].map((y, i) => {
          const h = 2.5 + Math.min(i, 6) * 0.5;
          return `M${100 - h} ${y + h} L100 ${y - h} L${100 + h} ${y + h}`;
        }),
      },
    ],
  },
  {
    id: 'dragon-head',
    width: 100,
    height: 100,
    shapes: [
      // Horns sweeping back, ridged.
      tube(
        [
          [38, 22],
          [30, 12],
          [24, 2],
        ],
        4.5,
        1.2,
        { tone: 0.72, tip: true, bands: 3 },
      ),
      tube(
        [
          [62, 22],
          [70, 12],
          [76, 2],
        ],
        4.5,
        1.2,
        { tone: 0.7, tip: true, bands: 3, shadeSide: -1 },
      ),
      {
        d: 'M50 10 C62 10 70 18 70 30 C70 42 66 54 62 66 C60 76 56 86 50 90 C44 86 40 76 38 66 C34 54 30 42 30 30 C30 18 38 10 50 10 Z',
        tone: 0.84,
        shade:
          'M54 11 C66 14 71 26 70 36 C68 50 64 64 60 74 C58 82 54 88 51 90 C58 66 62 34 54 11 Z',
        light: 'M36 24 C38 16 44 12 48 12 L42 34 Z',
        grooves: [
          'M36 38 C41 33 46 34 48 38',
          'M64 38 C59 33 54 34 52 38',
          'M44 18 C47 22 53 22 56 18',
        ],
        lines: [
          'M40 64 L39 72',
          'M43 70 L42 78',
          'M60 64 L61 72',
          'M57 70 L58 78',
          'M41 41 L46 42',
          'M59 41 L54 42',
        ],
        hatch: scaleField(30, 10, 70, 60, 5),
        dots: [
          [46, 84, 1.3],
          [54, 84, 1.3],
        ],
      },
    ],
  },
  {
    id: 'dragon-tail',
    width: 200,
    height: 200,
    shapes: [
      // A long tail curving away behind, tapering to a spade.
      tube(
        [
          [100, 40],
          [96, 24],
          [108, 10],
          [132, 10],
          [150, 22],
          [158, 42],
        ],
        7.5,
        2.5,
        { tone: 0.8, bands: 4 },
      ),
      { d: 'M150 44 L168 48 L162 62 L156 56 L150 64 L152 48 Z', tone: 0.86 },
    ],
  },
  {
    id: 'serpent-coil',
    width: 200,
    height: 200,
    // The body coiled in a spiral from the tail outside to the middle, in three lengths so each inner turn lies on
    // the one outside it, then the neck rising to the front.
    shapes: [
      ...[
        [0, 0.42],
        [0.4, 0.78],
        [0.76, 1],
      ].map(([from, to]) => coil(from, to)),
      {
        d: 'M89 106 C89 98 111 98 111 106 L108 140 C108 146 92 146 92 140 Z',
        tone: 0.84,
        lines: ['M92 118 L108 118', 'M92 126 L108 126', 'M93 134 L107 134'],
      },
    ],
  },
  {
    id: 'serpent-head',
    width: 60,
    height: 60,
    shapes: [
      // The cobra's hood, spread, with the spectacle mark on its back.
      {
        d: 'M30 3 C46 3 57 15 55 30 C53 42 43 50 30 52 C17 50 7 42 5 30 C3 15 14 3 30 3 Z',
        tone: 0.78,
        shade: 'M34 4 C48 7 57 19 55 32 C53 44 43 50 32 52 C42 40 42 20 34 4 Z',
        grooves: [
          'M16 14 C21 22 21 32 16 40',
          'M44 14 C39 22 39 32 44 40',
          'M22 18 C26 14 34 14 38 18 C36 24 24 24 22 18 Z',
        ],
        hatch: scaleField(5, 3, 55, 52, 4),
      },
      // The head, raised over the hood, its snout to the front.
      {
        d: 'M30 24 C38 24 43 31 42 40 C41 49 36 57 30 58 C24 57 19 49 18 40 C17 31 22 24 30 24 Z',
        tone: 0.88,
        shade: 'M32 25 C40 27 43 34 42 41 C41 50 36 56 31 58 C36 48 36 34 32 25 Z',
        grooves: ['M24 30 C27 28 33 28 36 30'],
        hatch: scaleField(18, 24, 42, 50, 3.5),
        lines: ['M27 55 L30 57.5 L33 55'],
      },
      dome(20.5, 40, 2.6, 3.2, 0.5),
      dome(39.5, 40, 2.6, 3.2, 0.5),
      dome(27.5, 52, 0.9, 1, 0.4),
      dome(32.5, 52, 0.9, 1, 0.4),
    ],
  },

  // ---- Held things: pointing down, the hand's grip near the top --------------------------------------------------
  {
    id: 'sword',
    width: 30,
    height: 80,
    shapes: [
      {
        d: 'M12 20 L18 20 L18.5 66 L15 78 L11.5 66 Z',
        tone: 0.92,
        steady: true,
        shade: 'M15 20 L18 20 L18.5 66 L15 78 Z',
        lines: ['M15 24 L15 62'],
      },
      { d: 'M2 14 C8 11 22 11 28 14 L28 19 C22 22 8 22 2 19 Z', tone: 0.84, dots: [[15, 16.5, 2]] },
      { d: 'M12.5 1 L17.5 1 L17.5 12 L12.5 12 Z', tone: 0.7, steady: true },
    ],
  },
  {
    id: 'greatsword',
    width: 40,
    height: 116,
    shapes: [
      {
        d: 'M16 26 L24 26 L24.5 96 L20 113 L15.5 96 Z',
        tone: 0.92,
        steady: true,
        shade: 'M20 26 L24 26 L24.5 96 L20 113 Z',
        lines: ['M20 30 L20 90'],
      },
      {
        d: 'M2 20 C4 15 8 16 10 18 L30 18 C32 16 36 15 38 20 C36 25 32 24 30 22 L10 22 C8 24 4 25 2 20 Z',
        tone: 0.84,
        dots: [[20, 20, 2.2]],
      },
      {
        d: 'M17 2 L23 2 L23 18 L17 18 Z',
        tone: 0.68,
        steady: true,
        lines: ['M17 6 L23 8', 'M17 10 L23 12', 'M17 14 L23 16'],
      },
    ],
  },
  {
    id: 'spear',
    width: 24,
    height: 122,
    shapes: [
      { d: 'M10.5 2 L13.5 2 L13.5 96 L10.5 96 Z', tone: 0.66, steady: true },
      dome(12, 3, 2.6, 2.6, 0.8),
      {
        d: 'M12 92 C18 98 19 106 12 120 C5 106 6 98 12 92 Z',
        tone: 0.92,
        shade: 'M12 92 C18 98 19 106 12 120 Z',
        lines: ['M12 96 L12 114'],
      },
      {
        d: 'M9.5 90 L14.5 90 L14.5 96 L9.5 96 Z',
        tone: 0.8,
        steady: true,
        lines: ['M9.5 93 L14.5 93'],
      },
    ],
  },
  {
    id: 'mace',
    width: 34,
    height: 86,
    shapes: [
      {
        d: 'M15 2 L19 2 L19 62 L15 62 Z',
        tone: 0.68,
        steady: true,
        lines: ['M15 6 L19 8', 'M15 10 L19 12'],
      },
      {
        d:
          Array.from({ length: 16 }, (_, k) => {
            const a = (k / 16) * Math.PI * 2;
            const r = k % 2 ? 9 : 14;
            return `${k ? 'L' : 'M'}${(17 + Math.cos(a) * r).toFixed(1)} ${(70 + Math.sin(a) * r).toFixed(1)}`;
          }).join(' ') + ' Z',
        tone: 0.84,
        shade: 'M17 56 L32 70 L17 84 Z',
      },
      dome(17, 70, 6, 6, 0.92),
    ],
  },
  {
    id: 'axe',
    width: 52,
    height: 86,
    shapes: [
      { d: 'M14 2 L18 2 L18 84 L14 84 Z', tone: 0.66, steady: true },
      {
        d: 'M18 52 C30 46 44 50 50 62 C48 72 42 80 32 84 C28 78 24 74 18 72 Z',
        tone: 0.9,
        shade: 'M34 52 C44 54 50 60 50 64 C48 72 42 80 32 84 C30 74 32 62 34 52 Z',
        grooves: ['M24 56 C30 62 32 70 30 78'],
      },
      { d: 'M14 58 L6 62 L14 68 Z', tone: 0.84 },
    ],
  },
  {
    id: 'staff',
    width: 36,
    height: 118,
    shapes: [
      {
        d: 'M16 2 C14 22 18 42 15 62 C13 82 17 92 16 102 L20 102 C21 92 17 82 19 62 C22 42 18 22 20 2 Z',
        tone: 0.62,
        lines: ['M16 30 C17 32 18 34 17 36', 'M18 70 C17 72 16 74 17 76'],
      },
      {
        d: 'M9 104 C8 98 12 96 14 100 L18 104 L22 100 C24 96 28 98 27 104 C26 108 22 106 18 108 C14 106 10 108 9 104 Z',
        tone: 0.7,
      },
      dome(18, 108, 7, 7, 0.96, { lines: ['M14 105 L18 110 L22 105'] }),
    ],
  },
  {
    id: 'sceptre',
    width: 26,
    height: 66,
    shapes: [
      {
        d: 'M11.5 2 L14.5 2 L14.5 46 L11.5 46 Z',
        tone: 0.86,
        steady: true,
        lines: ['M11.5 14 L14.5 14', 'M11.5 30 L14.5 30'],
      },
      { d: 'M8 44 L18 44 L18 48 L8 48 Z', tone: 0.9, steady: true },
      dome(13, 55, 7, 7, 0.95, { lines: ['M13 49 L13 61', 'M7 55 L19 55'] }),
    ],
  },
  {
    id: 'book',
    width: 52,
    height: 40,
    shapes: [
      // The cover, open, behind the pages.
      {
        d: 'M2 6 C14 1 22 3 26 7 C30 3 38 1 50 6 L50 35 C38 31 30 33 26 37 C22 33 14 31 2 35 Z',
        tone: 0.62,
      },
      {
        d: 'M5 7 C15 3 22 5 25.5 9 L25.5 34 C22 30 15 29 5 32 Z',
        tone: 0.94,
        grooves: [
          'M9 12 C14 10 19 10 22 12',
          'M9 17 C14 15 19 15 22 17',
          'M9 22 C14 20 19 20 22 22',
          'M9 27 C14 25 19 25 22 27',
        ],
      },
      {
        d: 'M47 7 C37 3 30 5 26.5 9 L26.5 34 C30 30 37 29 47 32 Z',
        tone: 0.9,
        shade: 'M38 5 C42 5 45 6 47 7 L47 32 C42 31 38 31 36 32 Z',
        grooves: [
          'M30 12 C33 10 38 10 43 12',
          'M30 17 C33 15 38 15 43 17',
          'M30 22 C33 20 38 20 43 22',
        ],
      },
    ],
  },
  {
    id: 'shield-kite',
    width: 48,
    height: 62,
    shapes: [
      {
        d: 'M2 6 C14 0 34 0 46 6 C48 28 38 48 24 60 C10 48 0 28 2 6 Z',
        tone: 0.84,
        shade: 'M24 2 C36 2 46 4 46 8 C46 30 36 48 24 60 Z',
        light: 'M8 8 C14 4 20 4 22 6 L14 20 Z',
        grooves: ['M8 10 C18 6 30 6 40 10 C40 26 32 42 24 52 C14 42 8 26 8 10 Z'],
        dots: [
          [24, 22, 3.2],
          [12, 8, 1.4],
          [36, 8, 1.4],
        ],
      },
    ],
  },
  {
    id: 'shield-round',
    width: 54,
    height: 54,
    shapes: [
      {
        ...dome(27, 27, 25, 25, 0.82),
        grooves: ['M27 7 C38 7 47 16 47 27 C47 38 38 47 27 47 C16 47 7 38 7 27 C7 16 16 7 27 7 Z'],
        dots: [27, 72, 117, 162, 207, 252, 297, 342].map((deg) => {
          const a = (deg * Math.PI) / 180;
          return [
            +(27 + Math.cos(a) * 22.5).toFixed(1),
            +(27 + Math.sin(a) * 22.5).toFixed(1),
            1.2,
          ];
        }),
      },
      dome(27, 27, 7, 7, 0.94),
    ],
  },
];
