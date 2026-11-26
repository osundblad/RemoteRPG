import { shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { Cutlery, Food, Thing } from './table-layout';

/**
 * What is eaten and drunk from on a table, drawn where its layout (table-layout.ts) puts it: plates and bowls with
 * their food, the cutlery, and mugs. Turned things are drawn with points mapped onto the picture ({@link turned}),
 * which the lanterns use too.
 */

/** A plate in its color with its food, the cutlery resting on it over the food, and the cutlery beside it. */
export function drawPlate(
  ctx: CanvasRenderingContext2D,
  plate: Extract<Thing, { kind: 'plate' }>,
  ink: number,
): void {
  const { x, y, r } = plate;
  withCastShadow(
    ctx,
    r * 0.12,
    () => {
      ctx.fillStyle = plate.color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    },
    0.6,
  );
  ctx.strokeStyle = softInk('#6f6a5c', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.65, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(111, 106, 92, 0.5)';
  ctx.stroke();
  for (const food of plate.food) {
    drawFood(ctx, food, ink);
  }
  for (const piece of plate.cutlery) {
    drawCutlery(ctx, piece, r * 1.4, ink);
  }
}

/** A bowl in its color: the rim, the shadowed inside, what is in it, and a spoon in it or beside it. */
export function drawBowl(
  ctx: CanvasRenderingContext2D,
  bowl: Extract<Thing, { kind: 'bowl' }>,
  ink: number,
): void {
  const { x, y, r, color } = bowl;
  withCastShadow(
    ctx,
    r * 0.25,
    () => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    },
    0.7,
  );
  ctx.strokeStyle = softInk('#6f6a5c', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  // The inside, deeper and in shadow, lit from the top left.
  const inside = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, r * 0.1, x, y, r * 0.8);
  inside.addColorStop(0, shade(color, -0.05));
  inside.addColorStop(1, shade(color, -0.35));
  ctx.beginPath();
  ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
  ctx.fillStyle = inside;
  ctx.fill();
  if (bowl.contents) {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = bowl.contents;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x - r * 0.18, y - r * 0.2, r * 0.22, r * 0.1, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fill();
  }
  for (const piece of bowl.cutlery) {
    drawCutlery(ctx, piece, r * 1.4, ink);
  }
}

/** A point given across and along from (x, y), turned by {@code angle}, on the picture. */
type Turned = (u: number, v: number) => [number, number];

/**
 * Maps points given relative to (x, y), turned by {@code angle}, onto the picture: turned things are drawn with
 * points of the picture, not on a turned canvas, so every point drawn is where it shows.
 */
export function turned(x: number, y: number, angle: number): Turned {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (u, v) => [x + u * cos - v * sin, y + u * sin + v * cos];
}

/** Adds the rectangle from (u0, v0) to (u1, v1), in turned coordinates, to the path. */
export function turnedRect(
  ctx: CanvasRenderingContext2D,
  p: Turned,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): void {
  ctx.moveTo(...p(u0, v0));
  ctx.lineTo(...p(u1, v0));
  ctx.lineTo(...p(u1, v1));
  ctx.lineTo(...p(u0, v1));
  ctx.closePath();
}

/** Adds an ellipse at (u, v) in turned coordinates, itself turned by {@code tilt} more, to the path. */
function turnedEllipse(
  ctx: CanvasRenderingContext2D,
  p: Turned,
  angle: number,
  u: number,
  v: number,
  rx: number,
  ry: number,
  tilt = 0,
): void {
  const [ex, ey] = p(u, v);
  ctx.moveTo(ex + Math.cos(angle + tilt) * rx, ey + Math.sin(angle + tilt) * rx);
  ctx.ellipse(ex, ey, rx, ry, angle + tilt, 0, Math.PI * 2);
}

/** Something to eat, from above. */
function drawFood(ctx: CanvasRenderingContext2D, food: Food, ink: number): void {
  const s = food.size;
  const a = food.angle;
  const p = turned(food.x, food.y, a);
  const ellipse = (u: number, v: number, rx: number, ry: number, tilt = 0) =>
    turnedEllipse(ctx, p, a, u, v, rx, ry, tilt);
  const circle = (u: number, v: number, r: number) => {
    const [cx, cy] = p(u, v);
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  };
  ctx.save();
  ctx.lineWidth = ink * 0.3;
  const shadowed = (color: string, shape: () => void) => {
    withCastShadow(
      ctx,
      s * 0.15,
      () => {
        ctx.beginPath();
        shape();
        ctx.fillStyle = color;
        ctx.fill();
      },
      0.5,
    );
  };
  if (food.kind === 'bread') {
    shadowed('#c48a45', () => ellipse(0, 0, s, s * 0.62));
    ctx.strokeStyle = softInk('#6a4520', 0.6);
    ctx.stroke();
    ctx.beginPath();
    ellipse(-s * 0.2, -s * 0.15, s * 0.55, s * 0.3);
    ctx.fillStyle = 'rgba(240, 200, 140, 0.35)';
    ctx.fill();
    ctx.strokeStyle = softInk('#7a4f24', 0.7);
    for (const cut of [-0.4, 0, 0.4]) {
      ctx.beginPath();
      ctx.moveTo(...p(s * (cut - 0.1), -s * 0.35));
      ctx.quadraticCurveTo(...p(s * (cut + 0.1), 0), ...p(s * (cut - 0.1), s * 0.35));
      ctx.stroke();
    }
  } else if (food.kind === 'meat') {
    // A drumstick: the meat, and the bone sticking out of it.
    ctx.strokeStyle = '#efe6d2';
    ctx.lineWidth = s * 0.18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(...p(s * 0.2, 0));
    ctx.lineTo(...p(s * 0.8, 0));
    ctx.stroke();
    ctx.beginPath();
    circle(s * 0.85, -s * 0.07, s * 0.1);
    circle(s * 0.85, s * 0.07, s * 0.1);
    ctx.fillStyle = '#efe6d2';
    ctx.fill();
    shadowed('#8a4a2a', () => ellipse(-s * 0.15, 0, s * 0.6, s * 0.45));
    ctx.lineWidth = ink * 0.3;
    ctx.strokeStyle = softInk('#4a2412', 0.6);
    ctx.stroke();
    ctx.beginPath();
    ellipse(-s * 0.3, -s * 0.15, s * 0.25, s * 0.12);
    ctx.fillStyle = 'rgba(200, 120, 70, 0.4)';
    ctx.fill();
  } else if (food.kind === 'cheese') {
    shadowed('#e8c24a', () => {
      ctx.moveTo(...p(-s * 0.5, -s * 0.45));
      ctx.lineTo(...p(s * 0.6, 0));
      ctx.lineTo(...p(-s * 0.5, s * 0.45));
      ctx.closePath();
    });
    ctx.strokeStyle = softInk('#8a6a1a', 0.6);
    ctx.stroke();
    // The rind along the back, and a hole or two.
    ctx.strokeStyle = '#c28a2a';
    ctx.lineWidth = s * 0.12;
    ctx.beginPath();
    ctx.moveTo(...p(-s * 0.44, -s * 0.4));
    ctx.lineTo(...p(-s * 0.44, s * 0.4));
    ctx.stroke();
    ctx.fillStyle = 'rgba(160, 120, 30, 0.55)';
    for (const [hu, hv, hr] of [
      [-0.1, -0.12, 0.09],
      [0.15, 0.08, 0.06],
    ]) {
      ctx.beginPath();
      circle(s * hu, s * hv, s * hr);
      ctx.fill();
    }
  } else if (food.kind === 'apple') {
    shadowed('#b8352a', () => circle(0, 0, s));
    ctx.strokeStyle = softInk('#5a1510', 0.6);
    ctx.stroke();
    ctx.beginPath();
    circle(-s * 0.35, -s * 0.35, s * 0.3);
    ctx.fillStyle = 'rgba(255, 200, 180, 0.4)';
    ctx.fill();
    ctx.beginPath();
    ellipse(s * 0.3, -s * 0.05, s * 0.32, s * 0.14, -0.6);
    ctx.fillStyle = '#5f8a3a';
    ctx.fill();
  } else {
    // Greens: a few leaves.
    for (const [lu, lv, tilt, color] of [
      [-0.3, -0.15, 0.4, '#5f8a3a'],
      [0.3, -0.1, -0.5, '#7aa648'],
      [0, 0.3, 1.4, '#4d7a30'],
    ] as const) {
      shadowed(color, () => ellipse(s * lu, s * lv, s * 0.45, s * 0.25, tilt));
    }
  }
  ctx.restore();
}

/** A knife, fork or spoon {@code length} long, from above. */
function drawCutlery(
  ctx: CanvasRenderingContext2D,
  piece: Cutlery,
  length: number,
  ink: number,
): void {
  const l = length / 2;
  const p = turned(piece.x, piece.y, piece.angle);
  const rect = (u0: number, v0: number, u1: number, v1: number) =>
    turnedRect(ctx, p, u0, v0, u1, v1);
  const shape = () => {
    ctx.beginPath();
    if (piece.kind === 'knife') {
      ctx.moveTo(...p(-l * 0.1, -l * 0.08));
      ctx.lineTo(...p(l * 0.75, -l * 0.1));
      ctx.quadraticCurveTo(...p(l, -l * 0.1), ...p(l, 0));
      ctx.lineTo(...p(-l * 0.1, l * 0.08));
      ctx.closePath();
    } else if (piece.kind === 'fork') {
      rect(-l, -l * 0.07, l * 0.25, l * 0.07);
      rect(l * 0.2, -l * 0.16, l * 0.48, l * 0.16);
      for (let t = 0; t < 4; t++) {
        const v = -l * 0.15 + t * l * 0.09;
        rect(l * 0.44, v, l, v + l * 0.05);
      }
    } else {
      rect(-l, -l * 0.07, l * 0.2, l * 0.07);
      turnedEllipse(ctx, p, piece.angle, l * 0.6, 0, l * 0.38, l * 0.24);
    }
  };
  withCastShadow(
    ctx,
    length * 0.05,
    () => {
      shape();
      ctx.fillStyle = '#cfd3d6';
      ctx.fill();
    },
    0.5,
  );
  ctx.strokeStyle = softInk('#4a4f55', 0.7);
  ctx.lineWidth = ink * 0.25;
  ctx.stroke();
  if (piece.kind === 'knife') {
    // A wooden handle.
    ctx.beginPath();
    rect(-l, -l * 0.09, -l * 0.1, l * 0.09);
    ctx.fillStyle = '#5b3f28';
    ctx.fill();
    ctx.stroke();
  }
}

const CLAY = '#7a5a3a';
const DRINK = '#c99a3a';

/**
 * What is seen inside a mug {@code fill} full (1 to the brim): the drink, darker the deeper down it is, or the mug's
 * own dark bottom when it is empty.
 */
export function mugInside(fill: number): string {
  return fill < 0.05 ? shade(CLAY, -0.55) : shade(DRINK, -0.75 * (1 - fill));
}

/**
 * How far, in parts of the mug's inside radius, the rim's shadow reaches across the drink from the side the light comes
 * from: nothing when full to the brim, more the deeper the drink lies.
 */
export function rimShadow(fill: number): number {
  return 0.55 * (1 - fill);
}

/** A mug and its handle; the less there is in it, the darker the drink deep inside and the wider the rim's shadow. */
export function drawMug(
  ctx: CanvasRenderingContext2D,
  mug: Extract<Thing, { kind: 'mug' }>,
  ink: number,
): void {
  const { x, y, r, fill } = mug;
  const clay = CLAY;
  withCastShadow(ctx, r * 0.3, () => {
    ctx.fillStyle = clay;
    ctx.fillRect(x + r * 0.7, y - r * 0.25, r * 0.6, r * 0.5);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = softInk('#3a2a1a', 0.5);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  ctx.fillStyle = mugInside(fill);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
  ctx.fill();
  if (fill < 1) {
    // The rim's shadow inside: a crescent on the side the light comes from (the top left), wider the deeper the
    // drink lies, so every level shows; and a soft ring all round, darker the emptier it is.
    const inner = r * 0.7;
    const reach = rimShadow(fill) * inner;
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(x - inner, y - inner, 2 * inner, 2 * inner);
    ctx.arc(x + reach * 0.6, y + reach * 0.8, inner, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(20, 12, 6, ${(0.25 + 0.3 * (1 - fill)).toFixed(3)})`;
    ctx.fill('evenodd');
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, inner, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(20, 12, 6, ${(0.45 * (1 - fill)).toFixed(3)})`;
    ctx.lineWidth = r * 0.12;
    ctx.stroke();
  }
}
