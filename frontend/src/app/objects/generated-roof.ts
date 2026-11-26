import { between, perlin, random, wholeBetween } from './noise';
import { PX_PER_SQUARE, rgba, shade } from './object-generator';
import { mottle, softInk } from './realism';
import { Point, shore, tracePolygon } from './shapes';
import { box, House } from './generated-house';

/**
 * The generated house's gabled roof (buildings.ts): courses of thatch, shingles or tiles on its two slopes, patches of
 * snow, and on a ruin the holes it has fallen in at, with the beams and rafters showing through and their edges
 * ragged.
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

/** The gabled roof: two slopes meeting at the ridge, lit from the top left, in courses of thatch, shingles or tiles. */
export function roof(house: House, snow: boolean): void {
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
