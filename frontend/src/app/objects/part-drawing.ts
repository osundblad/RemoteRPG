import { Carpet, CarpetPattern, drawCarpet } from './carpets';
import { Carving, CARVINGS, drawCarving } from './carvings';
import { between, pickOne, random } from './noise';
import { rgba, shade } from './object-generator';
import { drawStuffed, Stuffed } from './pillows';
import { softInk, withCastShadow } from './realism';
import { Point } from './shapes';
import { grimeAt, PATCHED, wornColor } from './worn-wood';
import { boxOf, middleOf, Ornament, Part, PartLook, Shape, Strand } from './parts';
import { woodTexture } from './wood-texture';

/**
 * A piece of furniture's parts (parts.ts) drawn, the lowest first, each casting a little shadow on what is below: wood
 * with its grain (wood-texture.ts), cloth as the carpets are and cushions as stuffed bags, ornaments, straws and fur,
 * steps and gilded trims, and the wear: stains, tears, cracks.
 */

/** The gold of a gilded trim. */
const GOLD = '#c9a447';
/** A cushion's stuffing, showing where its cloth is torn. */
const STUFFING = '#e3d9c1';
/** The stone of a throne's steps when the throne is gilded or stone. */
const STEP_STONE = '#8e8b84';

function trace(ctx: CanvasRenderingContext2D, shape: Shape): void {
  ctx.beginPath();
  if (shape.type === 'rect') {
    ctx.roundRect(shape.x, shape.y, shape.w, shape.h, Math.min(shape.r, shape.w / 2, shape.h / 2));
  } else if (shape.type === 'ellipse') {
    ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, Math.PI * 2);
  } else {
    shape.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}

/** The color a wooden part shows where there is no texture: its paint, or its material. */
const surface = (c: PartLook) => c.paint ?? c.material;
/** A color of the piece drawn plain, as dark as the grime makes the rest. */
const grimed = (c: PartLook, color: string) =>
  shade(color, grimeAt(c.grime ?? c.wear, PATCHED) - 1);
const isCarving = (design: Ornament | undefined): design is Carving =>
  CARVINGS.includes(design as Carving);

/** A piece as it shows: its wood and paint darker the more worn. */
function wornLook<T extends PartLook>(c: T): T {
  const grime = c.grime ?? c.wear;
  return {
    ...c,
    material: wornColor(c.material, grime),
    paint: c.paint && wornColor(c.paint, grime),
  };
}

/**
 * Draws a piece of furniture's parts: each in turn, the lowest first, casting a little shadow on what is below; wood
 * textured and lit from the top left, cloth as cushions and blankets are, knobs as balls; then the cracks a worn seat or
 * frame has, and on worn cloth stains and the stuffing showing through tears.
 */
export function drawParts(ctx: CanvasRenderingContext2D, look: PartLook, unsorted: Part[]): void {
  const c = wornLook(look);
  const u = Math.min(c.width, c.height);
  const parts = [...unsorted].sort((a, b) => a.level - b.level);
  const textured = { x: woodTexture(c, 'x'), y: woodTexture(c, 'y') };
  const ink = Math.max(0.8, u * 0.012);
  // Stains from a little worn, tears showing the stuffing from more: each drawn just after its cloth.
  const marks = [
    ...(c.wear > 0.4 ? stainsOf(c, parts, u) : []),
    ...(c.wear > 0.6 ? tearsOf(c, parts, u) : []),
  ];
  for (const [index, part] of parts.entries()) {
    const box = boxOf(part.shape);
    const middle = middleOf(part.shape);
    ctx.save();
    if (part.clip) {
      ctx.beginPath();
      ctx.rect(part.clip.x, part.clip.y, part.clip.w, part.clip.h);
      ctx.clip();
    }
    if (part.move) {
      const { pivot, dx, dy, turn } = part.move;
      ctx.translate(pivot.x + dx, pivot.y + dy);
      ctx.rotate(turn);
      ctx.translate(-pivot.x, -pivot.y);
    }
    if (isStuffed(part)) {
      drawStuffed(ctx, stuffedOf(c, part, index));
    } else if (part.material === 'cloth') {
      drawCarpet(ctx, cushionOf(c, part, index), box.x, box.y);
    } else if (part.material === 'ornament') {
      drawOrnament(ctx, part, c, u);
    } else if (part.material === 'step') {
      drawStep(ctx, part.shape, c, u, ink);
    } else if (part.material === 'straw') {
      drawStraws(ctx, part.strands ?? [], part.cloth ?? '#d9be6c');
    } else if (part.material === 'fur') {
      drawHairs(ctx, part.strands ?? [], part.cloth ?? '#8a7a68');
    } else {
      const base = surface(c);
      withCastShadow(ctx, u * (part.level > 1 ? 0.035 : 0.05), () => {
        trace(ctx, part.shape);
        ctx.fillStyle = base;
        ctx.fill();
      });
      const texture = textured[part.along];
      if (texture) {
        ctx.save();
        trace(ctx, part.shape);
        ctx.clip();
        ctx.drawImage(texture, 0, 0, c.width, c.height);
        ctx.restore();
      }
      // Lit from the top left: a ball strongly, a flat part gently.
      const r = Math.max(box.w, box.h);
      const light = ctx.createRadialGradient(
        box.x + box.w * 0.3,
        box.y + box.h * 0.3,
        r * 0.05,
        middle.x,
        middle.y,
        r * (part.material === 'knob' ? 0.6 : 0.9),
      );
      const strength = part.material === 'knob' ? 0.32 : 0.14;
      light.addColorStop(0, `rgba(255, 255, 255, ${strength})`);
      light.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
      light.addColorStop(1, `rgba(0, 0, 0, ${strength + 0.06})`);
      trace(ctx, part.shape);
      ctx.fillStyle = light;
      ctx.fill();
      ctx.strokeStyle = softInk(shade(base, -0.6), 0.55);
      ctx.lineWidth = ink;
      ctx.stroke();
      if (part.corner) {
        drawCornerCuts(ctx, part, base);
      }
      if (
        c.trim &&
        !part.splintered &&
        (part.role === 'back' || part.role === 'arm') &&
        part.shape.type !== 'ellipse'
      ) {
        drawTrim(ctx, part.shape, u);
      }
      if (part.role === 'seat' && c.wear > 0.6) {
        drawCrack(ctx, box, c, u, ink);
      }
    }
    ctx.restore();
    for (const mark of marks) {
      if (mark.on === part) {
        mark.draw(ctx);
      }
    }
  }
}

/** A mark on a cloth (a stain, a tear), drawn just after the cloth, so whatever lies over the cloth covers it. */
interface Mark {
  on: Part;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Stains on worn cloth: soft blots on its larger cloths, more the more worn, multiplied in so they are always darker than
 * the cloth they are on.
 */
function stainsOf(c: PartLook, parts: Part[], u: number): Mark[] {
  const rand = random(c.seed ^ 0x3b9aca07);
  const cloth = parts.filter(
    (p) => p.material === 'cloth' && !p.move && boxOf(p.shape).w * boxOf(p.shape).h > u * u * 0.15,
  );
  const stains = Math.round((c.wear - 0.4) * 8);
  const marks: Mark[] = [];
  for (let i = 0; i < stains && cloth.length > 0; i++) {
    const on = pickOne(rand, cloth);
    const box = boxOf(on.shape);
    const x = box.x + box.w * between(rand, 0.2, 0.8);
    const y = box.y + box.h * between(rand, 0.2, 0.8);
    const r = u * between(rand, 0.04, 0.09);
    const squash = between(rand, 0.6, 1);
    const turn = rand() * Math.PI;
    marks.push({
      on,
      draw: (ctx) => {
        // Multiplied into the cloth, a brownish shade: always darker than the cloth, whatever its color.
        const stain = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
        stain.addColorStop(0, 'rgba(120, 90, 60, 0.55)');
        stain.addColorStop(0.7, 'rgba(120, 90, 60, 0.3)');
        stain.addColorStop(1, 'rgba(120, 90, 60, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * squash, turn, 0, Math.PI * 2);
        ctx.fillStyle = stain;
        ctx.fill();
        ctx.restore();
      },
    });
  }
  return marks;
}

/**
 * An ornament carved or set into the wood: a dot or a square, a diamond, or a rosette of petals round a boss; darker
 * than the wood (gold where the chair is trimmed), lit from the top left.
 */
function drawOrnament(ctx: CanvasRenderingContext2D, part: Part, c: PartLook, u: number): void {
  const { x, y, w, h } = boxOf(part.shape);
  const r = w / 2;
  const cx = x + r;
  const cy = y + h / 2;
  // A tint is dirtied as the rest is.
  const color = part.tint
    ? wornColor(part.tint, c.grime ?? c.wear)
    : c.trim
      ? GOLD
      : shade(surface(c), -0.4);
  if (isCarving(part.ornament)) {
    const at = { x: cx, y: cy, w, h, angle: part.angle ?? 0, mirrored: !!part.mirrored };
    drawCarving(ctx, part.ornament, at, grimed(c, surface(c)));
    return;
  }
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = softInk(shade(color, -0.5), 0.6);
  ctx.lineWidth = Math.max(0.6, u * 0.006);
  ctx.beginPath();
  switch (part.ornament) {
    case 'square':
      ctx.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'diamond':
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.75, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 0.75, cy);
      ctx.closePath();
      break;
    case 'rosette':
      // Eight petals round a boss.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.moveTo(cx, cy);
        ctx.ellipse(
          cx + Math.cos(a) * r * 0.55,
          cy + Math.sin(a) * r * 0.55,
          r * 0.42,
          r * 0.22,
          a,
          0,
          Math.PI * 2,
        );
      }
      break;
    case 'gem':
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.closePath();
      break;
    default:
      ctx.ellipse(cx, cy, r, r, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (part.ornament === 'gem') {
    // Set in wood.
    ctx.lineWidth = Math.max(1, r * 0.3);
    ctx.strokeStyle = c.trim ? GOLD : shade(grimed(c, surface(c)), -0.45);
    ctx.stroke();
    // Its table, cut flat on top, lighter; the facets at its top left catching the light.
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.5, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, 0.22);
    ctx.fill();
  }
  if (part.ornament === 'rosette' || part.ornament === 'diamond') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.3, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, 0.35);
    ctx.fill();
    ctx.stroke();
  }
  // A glint on its top left.
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.3, cy - r * 0.3, r * 0.25, r * 0.25, 0, 0, Math.PI * 2);
  ctx.fillStyle = rgba(shade(color, 0.6), 0.5);
  ctx.fill();
  ctx.restore();
}

/**
 * Straws, in the order they lie, the lowest first: each a thin stroke with a darker edge, so straws lying across each
 * other stay apart. With a height, each first casts its shadow down to the right onto the straws already below it (never
 * on those over it, which are drawn later), and the lower it lies, the darker it is.
 */
function drawStraws(ctx: CanvasRenderingContext2D, straws: readonly Strand[], color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = (s: Strand, dx = 0, dy = 0) => {
    ctx.beginPath();
    ctx.moveTo(s.from.x + dx, s.from.y + dy);
    if (s.bend) {
      ctx.lineTo(s.bend.x + dx, s.bend.y + dy);
    }
    ctx.lineTo(s.to.x + dx, s.to.y + dy);
  };
  for (const s of straws) {
    const own = s.color ?? color;
    if (s.height !== undefined) {
      // The shadow: further from the straw the lower what it falls on lies.
      const off = 1 + (1 - s.height);
      trace(s, off * 0.7, off);
      ctx.strokeStyle = rgba(shade(own, -0.75), 0.25);
      ctx.lineWidth = s.width + 1.2;
      ctx.stroke();
    }
    // Lower straws are in the shade of those over them.
    const depth = s.height === undefined ? 0 : -0.35 + 0.4 * s.height ** 0.7;
    trace(s);
    ctx.strokeStyle = rgba(shade(own, -0.5 + depth * 0.5), 0.55);
    ctx.lineWidth = s.width + 0.8;
    ctx.stroke();
    trace(s);
    ctx.strokeStyle = shade(own, Math.max(-1, Math.min(1, s.shade * 0.15 + depth)));
    ctx.lineWidth = s.width;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A pelt's hairs, in the order they lie, the lowest first: each casts its shadow down to the right onto the hairs under
 * it, then is drawn from its root to its middle, and on, finer and lighter, to its tip, which catches the light. The
 * lower a hair lies, the darker it is.
 */
function drawHairs(ctx: CanvasRenderingContext2D, hairs: readonly Strand[], color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const clamp = (t: number) => Math.max(-1, Math.min(1, t));
  for (const s of hairs) {
    const own = s.color ?? color;
    const middle = s.bend ?? { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
    const depth = s.height === undefined ? 0 : -0.4 + 0.45 * s.height ** 0.8;
    const tone = s.shade * 0.15 + depth;
    ctx.beginPath();
    ctx.moveTo(s.from.x + 0.6, s.from.y + 0.8);
    ctx.lineTo(middle.x + 0.6, middle.y + 0.8);
    ctx.lineTo(s.to.x + 0.6, s.to.y + 0.8);
    ctx.strokeStyle = rgba(shade(own, -0.7), 0.15);
    ctx.lineWidth = s.width + 0.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.from.x, s.from.y);
    ctx.lineTo(middle.x, middle.y);
    ctx.strokeStyle = shade(own, clamp(tone));
    ctx.lineWidth = s.width;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(middle.x, middle.y);
    ctx.lineTo(s.to.x, s.to.y);
    ctx.strokeStyle = shade(own, clamp(tone + 0.1));
    ctx.lineWidth = s.width * 0.6;
    ctx.stroke();
  }
  ctx.restore();
}

/** A step up to a throne, or the dais it stands on: stone, or the throne's wood; its front edge lit, its shadow below. */
function drawStep(
  ctx: CanvasRenderingContext2D,
  shape: Shape,
  c: PartLook,
  u: number,
  ink: number,
): void {
  const color = grimed(
    c,
    c.gilt || c.stone ? wornColor(STEP_STONE, c.grime ?? c.wear) : c.material,
  );
  const box = boxOf(shape);
  withCastShadow(ctx, u * 0.03, () => {
    trace(ctx, shape);
    ctx.fillStyle = color;
    ctx.fill();
  });
  const light = ctx.createLinearGradient(box.x, box.y, box.x + box.w * 0.3, box.y + box.h);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
  light.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  trace(ctx, shape);
  ctx.fillStyle = light;
  ctx.fill();
  ctx.strokeStyle = softInk(shade(color, -0.55), 0.55);
  ctx.lineWidth = ink;
  ctx.stroke();
}

/** Whether a cloth part is stuffed (a pillow, a cushion) or rolled up rather than cloth lying flat. */
export function isStuffed(part: Part): boolean {
  return (
    part.material === 'cloth' &&
    (part.outline === 'pillow' ||
      part.outline === 'roll' ||
      (part.role === 'cushion' && (part.puff ?? 0.6) >= 0.3))
  );
}

/** A stuffed part as a pillow or cushion: a trimmed chair's cushion with a gilded cord. */
export function stuffedOf(c: PartLook, part: Part, index: number): Stuffed {
  const box = boxOf(part.shape);
  const pillow = part.role === 'pillow';
  return {
    kind: part.outline === 'roll' ? 'roll' : pillow ? 'pillow' : 'cushion',
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    turn: part.move?.turn ?? 0,
    round: part.shape.type === 'ellipse',
    corner: part.shape.type === 'rect' ? part.shape.r : 0,
    color: part.cloth ?? c.cloth,
    leather: part.leather ?? (!pillow && !!c.leather),
    grain: part.grain ?? c.grain,
    sacking: pillow && part.grain !== undefined,
    wear: c.wear,
    messiness: part.crumple ?? 0,
    trim: c.trim && !pillow ? GOLD : null,
    straps: part.straps,
    seed: (c.seed + index * 7919) >>> 0,
  };
}

/** A cloth part as a carpet: no fringe, swelling as its part does, frayed and rumpled the more worn the chair. */
export function cushionOf(c: PartLook, part: Part, index: number): Carpet {
  const box = boxOf(part.shape);
  const own = part.pattern;
  // A trimmed chair's cushion has a gilded border; a blanket its own pattern; anything else none.
  const pattern: CarpetPattern =
    own?.pattern ?? (c.trim && part.role === 'cushion' ? 'border' : 'plain');
  // A cloth lying flat (a seat's cloth, a blanket) rumples more than a cushion does.
  const flat = part.puff !== undefined && part.puff < 0.3;
  return {
    round: part.shape.type === 'ellipse',
    shape: part.outline === 'pelt' ? 'pelt' : undefined,
    width: box.w,
    height: box.h,
    main: part.cloth ?? c.cloth,
    pattern,
    patternColor: own?.color ?? GOLD,
    borderWidth: own?.borderWidth ?? 0.05,
    bandInset: own?.bandInset ?? 0.1,
    bandWidth: own?.bandWidth ?? 0.03,
    fringe: part.fringe !== undefined,
    fringeColor: part.fringe ?? c.cloth,
    unevenness: part.rumple ?? (flat ? 0.45 + c.wear * 0.4 : 0.15 + c.wear * 0.5),
    ragged: part.ragged ?? c.wear * 0.5,
    grain: part.grain ?? c.grain,
    leather: part.leather ?? c.leather,
    corner: part.shape.type === 'rect' ? part.shape.r : 0,
    puff: part.puff ?? 0.6,
    crumple: part.crumple,
    fold: part.fold,
    pile: part.pile,
    seed: (c.seed + index * 7919) >>> 0,
  };
}

/** What is cut into a seat's corner: a pyramid's and an octagon's edges, a disc's or block's inner line. */
function drawCornerCuts(ctx: CanvasRenderingContext2D, part: Part, color: string): void {
  const { x, y, w, h } = boxOf(part.shape);
  const m = middleOf(part.shape);
  ctx.save();
  ctx.lineWidth = Math.max(0.6, w * 0.045);
  ctx.strokeStyle = softInk(shade(color, -0.6), 0.6);
  ctx.beginPath();
  if (part.corner === 'pyramid') {
    const inset = w * 0.06;
    for (const [px, py] of [
      [x + inset, y + inset],
      [x + w - inset, y + inset],
      [x + w - inset, y + h - inset],
      [x + inset, y + h - inset],
    ]) {
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(px, py);
    }
  } else if (part.corner === 'octagon' && part.shape.type === 'poly') {
    for (const p of part.shape.points) {
      ctx.moveTo(m.x + (p.x - m.x) * 0.5, m.y + (p.y - m.y) * 0.5);
      ctx.lineTo(p.x, p.y);
    }
    part.shape.points.forEach((p, i) => {
      const at = [m.x + (p.x - m.x) * 0.5, m.y + (p.y - m.y) * 0.5] as const;
      if (i) {
        ctx.lineTo(...at);
      } else {
        ctx.moveTo(...at);
      }
    });
    ctx.closePath();
  } else if (part.corner === 'disc') {
    ctx.ellipse(m.x, m.y, w * 0.32, w * 0.32, 0, 0, Math.PI * 2);
  } else if (part.corner === 'block') {
    ctx.rect(x + w * 0.17, y + h * 0.17, w * 0.66, h * 0.66);
  }
  ctx.stroke();
  ctx.restore();
}

/** A gilded line just inside a part's edge. */
function drawTrim(ctx: CanvasRenderingContext2D, shape: Shape, u: number): void {
  ctx.save();
  const inset = Math.min(u * 0.025, Math.min(boxOf(shape).w, boxOf(shape).h) * 0.18);
  if (shape.type === 'rect') {
    trace(ctx, {
      ...shape,
      x: shape.x + inset,
      y: shape.y + inset,
      w: shape.w - 2 * inset,
      h: shape.h - 2 * inset,
      r: Math.max(0, shape.r - inset),
    });
  } else {
    const m = middleOf(shape);
    const box = boxOf(shape);
    const k = 1 - (2 * inset) / Math.max(box.w, box.h);
    trace(ctx, {
      type: 'poly',
      points: (shape as { points: Point[] }).points.map((p) => ({
        x: m.x + (p.x - m.x) * k,
        y: m.y + (p.y - m.y) * (1 - (2 * inset) / box.h),
      })),
    });
  }
  ctx.strokeStyle = rgba(GOLD, 0.9);
  ctx.lineWidth = Math.max(0.8, u * 0.012);
  ctx.stroke();
  ctx.restore();
}

/** A crack across a worn seat: a dark, jagged line from one side towards the other. */
function drawCrack(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  c: PartLook,
  u: number,
  ink: number,
): void {
  const rand = random(c.seed ^ 0x1f83d9ab);
  const reach = Math.min(1, (c.wear - 0.6) / 0.3);
  const y0 = box.y + box.h * between(rand, 0.3, 0.7);
  ctx.beginPath();
  ctx.moveTo(box.x + box.w * 0.08, y0);
  let y = y0;
  for (let t = 0.15; t <= 0.08 + 0.84 * reach; t += 0.07) {
    y += between(rand, -1, 1) * u * 0.025;
    ctx.lineTo(box.x + box.w * t, Math.max(box.y + 2, Math.min(box.y + box.h - 2, y)));
  }
  ctx.strokeStyle = rgba(shade(surface(c), -0.7), 0.8);
  ctx.lineWidth = Math.max(0.8, ink * 0.9);
  ctx.stroke();
}

/** Stuffing showing through tears in a worn chair's cloth: pale tufts on its cloth parts, more the more worn. */
function tearsOf(c: PartLook, parts: Part[], u: number): Mark[] {
  const rand = random(c.seed ^ 0x7a3c5e91);
  const cloth = parts.filter((p) => p.material === 'cloth' && p.role !== 'finial' && !p.move);
  const tears = Math.round((c.wear - 0.6) * 10);
  const marks: Mark[] = [];
  for (let i = 0; i < tears && cloth.length > 0; i++) {
    const on = pickOne(rand, cloth);
    const box = boxOf(on.shape);
    const x = box.x + box.w * between(rand, 0.25, 0.75);
    const y = box.y + box.h * between(rand, 0.25, 0.75);
    const r = u * between(rand, 0.025, 0.05);
    const squash = between(rand, 0.5, 0.9);
    const turn = rand() * Math.PI;
    marks.push({
      on,
      draw: (ctx) => {
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * squash, turn, 0, Math.PI * 2);
        ctx.fillStyle = STUFFING;
        ctx.fill();
        ctx.strokeStyle = softInk(shade(c.cloth, -0.5), 0.6);
        ctx.lineWidth = Math.max(0.6, u * 0.008);
        ctx.stroke();
      },
    });
  }
  return marks;
}
