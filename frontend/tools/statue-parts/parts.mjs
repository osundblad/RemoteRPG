import { dome } from './style.mjs';

/**
 * The statue parts, drawn as shapes in the shared style (see style.mjs). Every part faces down (south) and is lit from
 * the top left. Figure parts (bodies, arms, shoulders, wings) share one 200 by 200 space with the figure's centre at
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
    r: 4 + Math.min(1, t * 2.2) * 11,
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
  // The tail's tip is round; the other ends are hidden under the next length.
  return {
    d: `M${left[0]} L${left.slice(1).join(' L')} L${right.join(' L')} Z`,
    tone: 0.8,
    shade: `M${edge(-1).join(' L')} L${points
      .map((p) => `${(p.x - p.nx * p.r * 0.2).toFixed(1)} ${(p.y - p.ny * p.r * 0.2).toFixed(1)}`)
      .reverse()
      .join(' L')} Z`,
    grooves: points
      .filter((_, i) => i % 4 === 2)
      .map(
        (p) =>
          `M${(p.x + p.nx * p.r * 0.75).toFixed(1)} ${(p.y + p.ny * p.r * 0.75).toFixed(1)} L${(p.x - p.nx * p.r * 0.75).toFixed(1)} ${(p.y - p.ny * p.r * 0.75).toFixed(1)}`,
      ),
  };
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

  // ---- Heads (60 by 60, centred) -------------------------------------------------------------------------------------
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
      // Hind legs folded under at the back.
      dome(76, 66, 24, 28, 0.78, { grooves: ['M60 80 C64 88 74 92 84 90'] }),
      dome(124, 66, 24, 28, 0.76, { grooves: ['M140 80 C136 88 126 92 116 90'] }),
      // Front paws stretched out ahead.
      ...[72, 108].map((x) => ({
        d: `M${x} 136 L${x} 178 C${x} 189 ${x + 20} 189 ${x + 20} 178 L${x + 20} 136 Z`,
        tone: 0.82,
        shade: `M${x + 11} 136 L${x + 20} 136 L${x + 20} 178 C${x + 20} 185 ${x + 16} 188 ${x + 11} 188 Z`,
        lines: [
          `M${x + 5} 180 L${x + 5} 187`,
          `M${x + 10} 181 L${x + 10} 188`,
          `M${x + 15} 180 L${x + 15} 187`,
        ],
      })),
      {
        d: 'M66 72 C64 46 82 30 100 30 C118 30 136 46 134 72 L136 118 C138 138 122 150 100 150 C78 150 62 138 64 118 Z',
        tone: 0.82,
        shade:
          'M106 31 C122 36 130 52 128 70 L132 118 C134 136 122 148 104 150 C118 120 118 60 106 31 Z',
        light: 'M76 52 C80 40 88 34 96 33 L86 62 Z',
        grooves: ['M100 36 L100 112', 'M78 88 C84 94 90 96 96 96', 'M122 88 C116 94 110 96 104 96'],
      },
    ],
  },
  {
    id: 'lion-head',
    width: 100,
    height: 100,
    shapes: [
      {
        d: scallops(50, 46, 38, 40, 16, 6),
        tone: 0.74,
        shade: 'M56 4 C80 10 94 30 92 54 C90 76 74 90 56 92 C70 70 72 30 56 4 Z',
        grooves: Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return `M${(50 + Math.cos(a) * 22).toFixed(1)} ${(46 + Math.sin(a) * 24).toFixed(1)} L${(50 + Math.cos(a) * 36).toFixed(1)} ${(46 + Math.sin(a) * 38).toFixed(1)}`;
        }),
      },
      dome(33, 26, 6, 6, 0.8),
      dome(67, 26, 6, 6, 0.78),
      {
        ...dome(50, 50, 22, 26, 0.86),
        grooves: ['M38 50 C42 46 46 46 48 48', 'M62 50 C58 46 54 46 52 48', 'M50 32 L50 44'],
      },
      dome(50, 70, 13, 11, 0.9, { lines: ['M50 72 L50 79', 'M44 78 C47 81 53 81 56 78'] }),
      dome(50, 64, 5, 4, 0.6),
    ],
  },
  {
    id: 'lion-tail',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M97 36 C97 22 82 14 66 18 C54 22 48 30 50 40 L44 42 C40 28 50 12 66 8 C86 4 104 16 103 36 Z',
        tone: 0.78,
      },
      dome(46, 44, 7, 8, 0.72, { grooves: ['M42 42 L46 50', 'M48 40 L50 48'] }),
    ],
  },
  {
    id: 'gargoyle-body',
    width: 200,
    height: 200,
    shapes: [
      // Feet on either side at the back, toes clawed.
      ...[66, 134].map((x) => ({
        d: `M${x - 12} 60 C${x - 12} 50 ${x + 12} 50 ${x + 12} 60 L${x + 14} 84 L${x - 14} 84 Z`,
        tone: 0.76,
        lines: [`M${x - 10} 84 L${x - 12} 90`, `M${x} 84 L${x} 91`, `M${x + 10} 84 L${x + 12} 90`],
      })),
      // Arms reaching forward, the claws gripping the ledge in front.
      ...[
        [70, 66],
        [130, 134],
      ].map(([x, cx]) => ({
        d: `M${x - 9} 104 L${cx - 11} 146 C${cx - 12} 156 ${cx + 12} 156 ${cx + 11} 146 L${x + 9} 104 Z`,
        tone: 0.8,
        lines: [
          `M${cx - 8} 152 L${cx - 10} 160`,
          `M${cx} 154 L${cx} 162`,
          `M${cx + 8} 152 L${cx + 10} 160`,
        ],
      })),
      // The hunched back, its spine ridged.
      {
        d: 'M62 82 C58 56 80 40 100 40 C120 40 142 56 138 82 C142 106 128 128 100 132 C72 128 58 106 62 82 Z',
        tone: 0.8,
        shade: 'M106 41 C130 46 142 62 138 84 C136 106 124 126 104 132 C122 108 124 64 106 41 Z',
        light: 'M68 66 C74 52 84 46 94 44 L80 76 Z',
        grooves: ['M74 96 C82 104 92 108 100 108', 'M126 96 C118 104 108 108 100 108'],
      },
      ...[48, 60, 72, 84, 96].map((y) => ({
        d: `M97 ${y + 4} L100 ${y - 3} L103 ${y + 4} Z`,
        tone: 0.86,
      })),
    ],
  },
  {
    id: 'gargoyle-head',
    width: 60,
    height: 60,
    shapes: [
      // Horns sweeping back.
      { d: 'M21 24 C14 18 10 10 12 2 C16 8 22 14 27 20 Z', tone: 0.72 },
      { d: 'M39 24 C46 18 50 10 48 2 C44 8 38 14 33 20 Z', tone: 0.7 },
      {
        ...dome(30, 32, 14, 16, 0.82),
        grooves: ['M20 34 C24 30 28 30 29 33', 'M40 34 C36 30 32 30 31 33'],
      },
      // The snout, fangs over the lip.
      {
        d: 'M22 40 C24 50 28 56 30 56 C32 56 36 50 38 40 C34 44 26 44 22 40 Z',
        tone: 0.86,
        lines: ['M26 50 L27 54', 'M34 50 L33 54'],
        dots: [
          [27, 47, 1],
          [33, 47, 1],
        ],
      },
    ],
  },
  {
    id: 'bat-wing',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M80 78 C70 64 58 52 46 44 C36 36 24 30 12 26 C21 40 21 50 15 62 C26 70 28 82 25 96 C40 92 56 94 80 96 Z',
        tone: 0.74,
        shade: ['M46 46 C36 58 30 70 25 96 C40 92 56 94 80 96 Z'],
        grooves: ['M46 46 L13 27', 'M46 46 L16 61', 'M46 46 L26 95', 'M46 46 L72 92'],
      },
      // The arm bone along the wing's front edge, and its claw.
      {
        d: 'M82 82 C72 66 60 54 48 46 L44 42 C56 48 72 60 86 76 Z',
        tone: 0.86,
      },
      { d: 'M46 44 L40 36 L48 40 Z', tone: 0.9 },
    ],
  },
  {
    id: 'dragon-body',
    width: 200,
    height: 200,
    shapes: [
      // Legs splayed out: hind legs to the back, forelegs to the front, each with three claws.
      ...[
        [80, 66, 56, 48],
        [120, 66, 144, 48],
        [82, 116, 58, 138],
        [118, 116, 142, 138],
      ].map(([x0, y0, x1, y1]) => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const nx = (-(y1 - y0) / len) * 7;
        const ny = ((x1 - x0) / len) * 7;
        const dx = ((x1 - x0) / len) * 7;
        const dy = ((y1 - y0) / len) * 7;
        return {
          d: `M${(x0 + nx).toFixed(1)} ${(y0 + ny).toFixed(1)} L${(x1 + nx * 0.7).toFixed(1)} ${(y1 + ny * 0.7).toFixed(1)} C${(x1 + dx + nx * 0.7).toFixed(1)} ${(y1 + dy + ny * 0.7).toFixed(1)} ${(x1 + dx - nx * 0.7).toFixed(1)} ${(y1 + dy - ny * 0.7).toFixed(1)} ${(x1 - nx * 0.7).toFixed(1)} ${(y1 - ny * 0.7).toFixed(1)} L${(x0 - nx).toFixed(1)} ${(y0 - ny).toFixed(1)} Z`,
          tone: 0.78,
          lines: [-0.7, 0, 0.7].map(
            (k) =>
              `M${(x1 + dx * 0.6 + nx * k).toFixed(1)} ${(y1 + dy * 0.6 + ny * k).toFixed(1)} L${(x1 + dx * 1.5 + nx * k * 1.3).toFixed(1)} ${(y1 + dy * 1.5 + ny * k * 1.3).toFixed(1)}`,
          ),
        };
      }),
      {
        d: 'M84 62 C82 44 92 34 100 34 C108 34 118 44 116 62 L121 110 C123 132 113 146 100 150 C87 146 77 132 79 110 Z',
        tone: 0.82,
        shade:
          'M104 35 C114 40 118 50 116 62 L121 110 C123 130 114 144 102 150 C112 120 112 64 104 35 Z',
        light: 'M86 52 C88 42 94 37 98 36 L92 64 Z',
        grooves: [
          'M86 76 L100 84 L114 76',
          'M84 92 L100 100 L116 92',
          'M84 108 L100 116 L116 108',
          'M86 124 L100 132 L114 124',
        ],
      },
      ...[44, 58, 72, 86, 100, 114, 128].map((y) => ({
        d: `M97.5 ${y + 3} L100 ${y - 4} L102.5 ${y + 3} Z`,
        tone: 0.86,
      })),
    ],
  },
  {
    id: 'dragon-head',
    width: 100,
    height: 100,
    shapes: [
      { d: 'M38 24 C30 18 24 10 24 2 C30 8 38 14 44 20 Z', tone: 0.72 },
      { d: 'M62 24 C70 18 76 10 76 2 C70 8 62 14 56 20 Z', tone: 0.7 },
      {
        d: 'M50 10 C64 10 72 22 70 38 L64 74 C62 88 56 94 50 94 C44 94 38 88 36 74 L30 38 C28 22 36 10 50 10 Z',
        tone: 0.84,
        shade: 'M54 11 C66 14 72 26 70 38 L64 74 C62 86 57 93 51 94 C60 70 62 34 54 11 Z',
        light: 'M36 26 C38 18 44 13 48 12 L42 36 Z',
        grooves: ['M34 40 C40 36 46 38 48 42', 'M66 40 C60 36 54 38 52 42', 'M50 18 L50 34'],
        lines: ['M39 66 L37 76', 'M42 70 L40 80', 'M61 66 L63 76', 'M58 70 L60 80'],
        dots: [
          [45, 88, 1.3],
          [55, 88, 1.3],
        ],
      },
    ],
  },
  {
    id: 'dragon-tail',
    width: 200,
    height: 200,
    shapes: [
      {
        d: 'M94 40 C92 24 100 12 116 10 C136 8 154 18 160 34 C164 44 160 52 152 54 L146 50 C152 46 152 38 148 30 C142 20 130 16 118 18 C106 20 104 30 106 40 Z',
        tone: 0.8,
        grooves: ['M100 26 C104 20 110 16 118 14', 'M140 16 C148 20 154 26 156 34'],
      },
      { d: 'M146 50 L166 56 L152 70 Z', tone: 0.86 },
      ...[
        [120, 13],
        [134, 13],
        [148, 20],
      ].map(([x, y]) => ({
        d: `M${x - 4} ${y + 2} L${x} ${y - 6} L${x + 4} ${y + 2} Z`,
        tone: 0.9,
      })),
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
      // The cobra's hood, spread.
      {
        d: 'M30 4 C46 4 56 16 54 30 C52 42 42 50 30 52 C18 50 8 42 6 30 C4 16 14 4 30 4 Z',
        tone: 0.78,
        shade: 'M34 5 C48 8 56 20 54 32 C52 44 42 50 32 52 C42 40 42 20 34 5 Z',
        grooves: ['M18 14 C22 22 22 32 18 40', 'M42 14 C38 22 38 32 42 40', 'M30 8 L30 24'],
      },
      {
        d: 'M30 26 C38 26 42 34 40 44 C38 52 34 57 30 57 C26 57 22 52 20 44 C18 34 22 26 30 26 Z',
        tone: 0.88,
        dots: [
          [25, 38, 1.4],
          [35, 38, 1.4],
        ],
        lines: ['M27 52 L30 55 L33 52'],
      },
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
