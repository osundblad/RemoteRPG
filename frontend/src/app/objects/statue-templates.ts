import { between, random, Random } from './noise';
import { FIGURE_CENTRE, FIGURE_UNITS, PartPoint, statuePart } from './statue-parts';

/**
 * What each kind of statue is made of: slots that each hold one of a few parts, attached to a joint of another slot's
 * part, varied a little by the seed. {@link composeStatue} turns a kind, its settings and a seed into the parts to
 * draw and where, in the figure parts' units (the figure's centre at (100, 100), 200 across).
 */

/** One place in a statue that holds a part. */
export interface Slot {
  name: string;
  /** The slot whose part this one attaches to; left out for the root (the body). */
  parent?: string;
  /** The joint of the parent's part it attaches to. */
  socket?: string;
  /** The parts that may fill it, one picked by the seed. */
  parts: readonly string[];
  /** A setting that picks the part, as setting value to part id; other values (such as "any") leave it to the seed. */
  choice?: { setting: string; parts: Readonly<Record<string, string>> };
  /** Mirrored: one drawn right arm or wing serves as the left. */
  mirror?: boolean;
  /** How often the part is mirrored at random, from 0 to 1, for a tail that may curl either way. */
  mirrorChance?: number;
  /** How far the part is turned as it sits, in degrees, clockwise (mirrored slots turn the other way). */
  angle?: number;
  /** How far the part may turn either way from there, in degrees. */
  rotate?: number;
  /** The part's size as it sits, as a factor (1, as drawn, by default). */
  size?: number;
  /** How much larger or smaller than that the part may be, as a fraction. */
  scale?: number;
  /** How often the slot is filled, from 0 to 1: 1 (always) by default. */
  chance?: number;
  /** The drawing order: lower layers first. */
  layer: number;
  /** How a broken statue may lose it: falling off whole, or snapping across. */
  breaks?: 'off' | 'snap';
}

/** A kind of statue. */
export interface StatueTemplate {
  id: string;
  slots: readonly Slot[];
  /**
   * For broken pieces lying about rather than a statue: how many of the slots' pieces to scatter (each slot at most
   * once), and the rubble slot whose part lies among them, how many times.
   */
  scatter?: {
    pieces: readonly [number, number];
    rubble: string;
    rubbleCount: readonly [number, number];
  };
}

/** An affine transform as a canvas takes it: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

/** A jagged line across a part where it snapped, and the side of it that is drawn. */
export interface Cut {
  /** Points of the jagged line from the part's left edge to its right, in its units. */
  line: readonly PartPoint[];
  /** "before" draws the part above the line (its grip), "after" the piece below it. */
  keep: 'before' | 'after';
}

/** A part placed in the statue. */
export interface Placed {
  slot: string;
  part: string;
  /** From the part's units to the figure's units. */
  transform: Matrix;
  layer: number;
  cut?: Cut;
}

/** The parts of a statue: those standing, in drawing order, and those lying broken off around it. */
export interface Composition {
  parts: readonly Placed[];
  fallen: readonly Placed[];
}

/** The weapons a warrior may hold, by the weapon setting's values. */
const WEAPON_PARTS = { sword: 'sword', spear: 'spear', mace: 'mace', axe: 'axe' };

/**
 * The wings' layer, over every other: a statue is seen from above, so wings rising from the back lie over the body
 * and head, not under them.
 */
const WINGS = 7;

const plateArms = (part: string): Slot[] => [
  { name: 'armR', socket: 'shoulderR', parts: [part], rotate: 4, layer: 3 },
  { name: 'armL', socket: 'shoulderL', parts: [part], mirror: true, rotate: 4, layer: 3 },
];

export const STATUE_TEMPLATES: readonly StatueTemplate[] = [
  {
    id: 'warrior',
    slots: [
      { name: 'body', parts: ['body-armour'], layer: 1 },
      ...plateArms('arm-plate-forward'),
      {
        name: 'weapon',
        parent: 'armR',
        socket: 'hand',
        parts: Object.values(WEAPON_PARTS),
        choice: { setting: 'weapon', parts: WEAPON_PARTS },
        rotate: 8,
        layer: 2,
        breaks: 'snap',
      },
      {
        name: 'shield',
        parent: 'armL',
        socket: 'hand',
        parts: ['shield-kite', 'shield-round'],
        rotate: 8,
        layer: 4,
      },
      { name: 'shoulders', socket: 'centre', parts: ['pauldrons'], layer: 5 },
      {
        name: 'head',
        socket: 'neck',
        parts: ['helm-visor', 'helm-great'],
        rotate: 6,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'knight',
    slots: [
      { name: 'body', parts: ['body-armour'], layer: 1 },
      ...plateArms('arm-plate-in'),
      {
        name: 'sword',
        socket: 'front',
        parts: ['greatsword'],
        size: 0.72,
        rotate: 3,
        layer: 2,
        breaks: 'snap',
      },
      { name: 'shoulders', socket: 'centre', parts: ['pauldrons'], layer: 5 },
      { name: 'head', socket: 'neck', parts: ['helm-great'], rotate: 6, layer: 6, breaks: 'off' },
    ],
  },
  {
    id: 'mage',
    slots: [
      { name: 'body', parts: ['body-robe'], layer: 1 },
      { name: 'armR', socket: 'shoulderR', parts: ['arm-sleeve-forward'], rotate: 4, layer: 3 },
      {
        name: 'armL',
        socket: 'shoulderL',
        parts: ['arm-sleeve-forward', 'arm-sleeve-in'],
        mirror: true,
        rotate: 4,
        layer: 3,
      },
      {
        name: 'staff',
        parent: 'armR',
        socket: 'hand',
        parts: ['staff'],
        size: 0.8,
        rotate: 8,
        layer: 2,
        breaks: 'snap',
      },
      { name: 'head', socket: 'neck', parts: ['hood'], rotate: 6, layer: 6, breaks: 'off' },
    ],
  },
  {
    id: 'priest',
    slots: [
      { name: 'body', parts: ['body-robe'], layer: 1 },
      { name: 'armR', socket: 'shoulderR', parts: ['arm-sleeve-in'], rotate: 3, layer: 3 },
      {
        name: 'armL',
        socket: 'shoulderL',
        parts: ['arm-sleeve-in'],
        mirror: true,
        rotate: 3,
        layer: 3,
      },
      { name: 'book', socket: 'front', parts: ['book'], rotate: 6, layer: 2, breaks: 'off' },
      {
        name: 'head',
        socket: 'neck',
        parts: ['head-tonsure', 'hood'],
        rotate: 6,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'king',
    slots: [
      { name: 'body', parts: ['body-royal'], layer: 1 },
      { name: 'armR', socket: 'shoulderR', parts: ['arm-sleeve-forward'], rotate: 4, layer: 3 },
      {
        name: 'armL',
        socket: 'shoulderL',
        parts: ['arm-sleeve-forward'],
        mirror: true,
        rotate: 4,
        layer: 3,
      },
      {
        name: 'sceptre',
        parent: 'armR',
        socket: 'hand',
        parts: ['sceptre'],
        rotate: 8,
        layer: 2,
        breaks: 'snap',
      },
      { name: 'head', socket: 'neck', parts: ['head-crown'], rotate: 5, layer: 6, breaks: 'off' },
    ],
  },
  {
    id: 'angel',
    slots: [
      { name: 'body', parts: ['body-robe'], layer: 1 },
      {
        name: 'wingR',
        socket: 'backR',
        parts: ['wing'],
        angle: 18,
        rotate: 5,
        scale: 0.05,
        layer: WINGS,
      },
      {
        name: 'wingL',
        socket: 'backL',
        parts: ['wing'],
        mirror: true,
        angle: 18,
        rotate: 5,
        scale: 0.05,
        layer: WINGS,
      },
      { name: 'armR', socket: 'shoulderR', parts: ['arm-sleeve-in'], rotate: 3, layer: 3 },
      {
        name: 'armL',
        socket: 'shoulderL',
        parts: ['arm-sleeve-in'],
        mirror: true,
        rotate: 3,
        layer: 3,
      },
      {
        name: 'head',
        socket: 'neck',
        parts: ['head-long-hair'],
        rotate: 6,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'bust',
    slots: [
      { name: 'body', parts: ['bust-toga', 'bust-armour'], layer: 1 },
      {
        name: 'head',
        socket: 'neck',
        parts: ['bust-curls', 'bust-bearded'],
        rotate: 8,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'face',
    slots: [
      { name: 'face', parts: ['giant-face'], rotate: 6, layer: 1, breaks: 'snap' },
      { name: 'crown', socket: 'centre', parts: ['face-crown'], chance: 0.4, layer: 2 },
    ],
  },
  {
    id: 'lion',
    slots: [
      { name: 'body', parts: ['lion-body'], layer: 1 },
      {
        name: 'tail',
        socket: 'tail',
        parts: ['lion-tail'],
        mirrorChance: 0.5,
        rotate: 12,
        layer: 0,
      },
      {
        name: 'head',
        socket: 'neck',
        parts: ['lion-head'],
        size: 1.02,
        rotate: 8,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'gargoyle',
    slots: [
      { name: 'body', parts: ['gargoyle-body'], layer: 1 },
      {
        name: 'wingR',
        socket: 'backR',
        parts: ['bat-wing'],
        size: 0.8,
        angle: 22,
        rotate: 6,
        layer: WINGS,
      },
      {
        name: 'wingL',
        socket: 'backL',
        parts: ['bat-wing'],
        mirror: true,
        size: 0.8,
        angle: 22,
        rotate: 6,
        layer: WINGS,
      },
      {
        name: 'head',
        socket: 'neck',
        parts: ['gargoyle-head'],
        size: 1.05,
        rotate: 10,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'dragon',
    slots: [
      { name: 'body', parts: ['dragon-body'], layer: 1 },
      {
        name: 'tail',
        socket: 'tail',
        parts: ['dragon-tail'],
        mirrorChance: 0.5,
        rotate: 10,
        layer: 0,
      },
      {
        name: 'wingR',
        socket: 'backR',
        parts: ['bat-wing'],
        size: 1.05,
        angle: 6,
        rotate: 6,
        layer: WINGS,
      },
      {
        name: 'wingL',
        socket: 'backL',
        parts: ['bat-wing'],
        mirror: true,
        size: 1.05,
        angle: 6,
        rotate: 6,
        layer: WINGS,
      },
      {
        name: 'head',
        socket: 'neck',
        parts: ['dragon-head'],
        size: 0.68,
        rotate: 12,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'serpent',
    slots: [
      { name: 'body', parts: ['serpent-coil'], layer: 1 },
      {
        name: 'head',
        socket: 'neck',
        parts: ['serpent-head'],
        size: 1.25,
        rotate: 12,
        layer: 6,
        breaks: 'off',
      },
    ],
  },
  {
    id: 'pieces',
    scatter: { pieces: [2, 3], rubble: 'rubble', rubbleCount: [3, 6] },
    slots: [
      { name: 'head', parts: ['bust-curls', 'bust-bearded'], size: 0.8, layer: 1 },
      { name: 'helm', parts: ['helm-visor', 'helm-great'], size: 1.3, layer: 1 },
      { name: 'hand', parts: ['piece-hand'], size: 0.7, layer: 1 },
      { name: 'foot', parts: ['piece-foot'], size: 0.75, layer: 1 },
      { name: 'arm', parts: ['piece-forearm'], size: 0.8, layer: 1 },
      { name: 'rubble', parts: ['piece-chunk'], scale: 0.3, layer: 0 },
    ],
  },
  {
    id: 'hooded-face',
    slots: [{ name: 'face', parts: ['giant-face-hooded'], rotate: 6, layer: 1, breaks: 'snap' }],
  },
];

/** The template of a kind of statue; the first (the warrior) for an unknown one. Its first slot is the root (the body). */
export function statueTemplate(id: string): StatueTemplate {
  return STATUE_TEMPLATES.find((t) => t.id === id) ?? STATUE_TEMPLATES[0];
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The transform that applies {@code n} first, then {@code m}. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** Where a point ends up under a transform. */
export function apply(m: Matrix, p: PartPoint): PartPoint {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const rotate = (radians: number): Matrix => {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [c, s, -s, c, 0, 0];
};
const scaling = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];

/**
 * The transform placing a part with its pivot on {@code at}, turned by {@code angle}, scaled and perhaps mirrored
 * (about its pivot, so a mirrored right arm on the left shoulder matches the right one).
 */
function placing(
  pivot: PartPoint,
  at: PartPoint,
  angle: number,
  scale: number,
  mirror: boolean,
): Matrix {
  return [
    translate(at.x, at.y),
    rotate(angle),
    scaling(mirror ? -scale : scale, scale),
    translate(-pivot.x, -pivot.y),
  ].reduce((m, n) => multiply(m, n), IDENTITY);
}

/** A jagged line across a part of the given width at about {@code y}. */
function jaggedLine(width: number, y: number, rand: Random): PartPoint[] {
  const steps = 5;
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: (width * i) / steps,
    y: y + (i === 0 || i === steps ? 0 : between(rand, -3, 3)),
  }));
}

/** What a statue looks like: the kind's settings that matter to its parts. */
export interface StatueOptions {
  /** A setting a slot may choose its part by, such as weapon. */
  settings?: Readonly<Record<string, string>>;
  /** "kept", "weathered" or "ruined": a ruined statue has lost its head or has its weapon snapped, or both. */
  condition?: string;
  /** How far from the centre pieces may fall, in figure units: inside the picture. */
  bound?: number;
}

/** The radius of a part around its centre when it lies on its own, in its units, as drawn (about two thirds of its box). */
const pieceRadius = (width: number, height: number) => Math.hypot(width, height) * 0.33;

/**
 * The parts of a statue of the given kind and where they go, the same for the same kind, options and seed. A ruined
 * statue loses a part that can fall off (its head lies nearby, a stump on its neck) or has one snapped (the piece lies
 * nearby), or both.
 */
export function composeStatue(kind: string, options: StatueOptions, seed: number): Composition {
  const template = statueTemplate(kind);
  if (template.scatter) {
    return scatterPieces(template, template.scatter, options.bound ?? 120, seed);
  }
  const rand = random(seed);
  const ruined = options.condition === 'ruined';
  const bound = options.bound ?? 120;

  // What a ruined statue has lost: decided first, so the parts' variation stays the same with and without damage.
  const offSlots = template.slots.filter((s) => s.breaks === 'off');
  const snapSlots = template.slots.filter((s) => s.breaks === 'snap');
  const damage = random((seed ^ 0x5bd1e995) >>> 0);
  // A ruined statue always loses something: a part off where it has nothing that can snap, more often than not anyway.
  const loseOff = ruined && offSlots.length > 0 && (snapSlots.length === 0 || damage() < 0.55);
  const off = loseOff ? offSlots[Math.floor(damage() * offSlots.length)].name : null;
  const snap =
    ruined && snapSlots.length > 0 && (!off || damage() < 0.4)
      ? snapSlots[Math.floor(damage() * snapSlots.length)].name
      : null;
  const fallAngle = damage() * Math.PI * 2;

  const transforms = new Map<string, Matrix>();
  const chosenParts = new Map<string, string>();
  const parts: Placed[] = [];
  const fallen: Placed[] = [];
  let fell = 0;
  /** Lays a piece on the ground around the statue, turned at random, inside the picture. */
  const lay = (slot: Slot, part: string, centre: PartPoint, radius: number, cut?: Cut) => {
    const angle = fallAngle + fell++ * 2.1 + between(damage, -0.4, 0.4);
    const distance = Math.max(0, Math.min(between(damage, 70, 95), bound - radius));
    const at = {
      x: FIGURE_CENTRE.x + Math.cos(angle) * distance,
      y: FIGURE_CENTRE.y + Math.sin(angle) * distance,
    };
    fallen.push({
      slot: slot.name,
      part,
      transform: placing(centre, at, damage() * Math.PI * 2, 1, false),
      layer: -1,
      cut,
    });
  };

  const root = template.slots[0];
  for (const slot of template.slots) {
    // Every slot takes its random numbers whether or not it is drawn, so the others do not change.
    const pick = rand();
    const turn = (((slot.angle ?? 0) + between(rand, -1, 1) * (slot.rotate ?? 0)) * Math.PI) / 180;
    const grow = (slot.size ?? 1) * (1 + between(rand, -1, 1) * (slot.scale ?? 0));
    const present = rand() < (slot.chance ?? 1);
    const mirrored = !!slot.mirror !== rand() < (slot.mirrorChance ?? 0);
    const chosen = slot.choice ? options.settings?.[slot.choice.setting] : undefined;
    const partId =
      chosen && slot.choice?.parts[chosen]
        ? slot.choice.parts[chosen]
        : slot.parts[Math.floor(pick * slot.parts.length)];
    const part = statuePart(partId);

    if (!present) {
      continue;
    }
    let at = FIGURE_CENTRE;
    if (slot !== root) {
      const holder = slot.parent ?? root.name;
      const holderTransform = transforms.get(holder);
      const holderPart = chosenParts.get(holder);
      const socket =
        holderPart && slot.socket ? statuePart(holderPart).sockets?.[slot.socket] : undefined;
      if (!holderTransform || !socket) {
        // A slot whose holder lacks the joint is left out; the catalogue tests keep this from happening.
        continue;
      }
      at = apply(holderTransform, socket);
    }
    const transform = placing(part.pivot, at, mirrored ? -turn : turn, grow, mirrored);
    transforms.set(slot.name, transform);
    chosenParts.set(slot.name, partId);

    if (slot.name === off) {
      lay(slot, partId, part.pivot, pieceRadius(part.width, part.height));
      const stump = statuePart('neck-stump');
      parts.push({
        slot: slot.name,
        part: stump.id,
        transform: placing(stump.pivot, at, turn, 1, false),
        layer: slot.layer,
      });
    } else if (slot.name === snap && part.snap) {
      const y = between(damage, part.snap[0], part.snap[1]);
      const line = jaggedLine(part.width, y, damage);
      parts.push({
        slot: slot.name,
        part: partId,
        transform,
        layer: slot.layer,
        cut: { line, keep: 'before' },
      });
      const length = part.height - y;
      const cut: Cut = { line, keep: 'after' };
      if (part.width >= FIGURE_UNITS) {
        // A piece of a big part (a giant face) has no room to lie elsewhere: it slides a little away from the break,
        // turned a little, still on the picture.
        const pivot = apply(transform, { x: part.width / 2, y });
        const along = apply(transform, { x: part.width / 2, y: y + 1 });
        const gap = between(damage, 10, 18);
        const away = { x: (along.x - pivot.x) * gap, y: (along.y - pivot.y) * gap };
        const tilt = between(damage, -0.25, 0.25);
        const slid = [
          translate(pivot.x + away.x, pivot.y + away.y),
          rotate(tilt),
          translate(-pivot.x, -pivot.y),
          transform,
        ].reduce((m, n) => multiply(m, n), IDENTITY);
        fallen.push({ slot: slot.name, part: partId, transform: slid, layer: -1, cut });
      } else {
        lay(
          slot,
          partId,
          { x: part.width / 2, y: y + length / 2 },
          Math.hypot(part.width, length) / 2,
          cut,
        );
      }
    } else {
      parts.push({ slot: slot.name, part: partId, transform, layer: slot.layer });
    }
  }
  parts.sort((a, b) => a.layer - b.layer);
  return { parts, fallen };
}

/**
 * Broken pieces lying about: a few of the template's pieces, each turned any way, and rubble among them, spread over
 * the picture without lying on each other where there is room. All of them are "fallen": nothing stands.
 */
function scatterPieces(
  template: StatueTemplate,
  scatter: NonNullable<StatueTemplate['scatter']>,
  bound: number,
  seed: number,
): Composition {
  const rand = random(seed);
  const rubble = template.slots.find((s) => s.name === scatter.rubble);
  const pool = template.slots.filter((s) => s !== rubble);
  const count = Math.min(
    pool.length,
    Math.floor(between(rand, scatter.pieces[0], scatter.pieces[1] + 1)),
  );
  const chosen: Slot[] = [];
  while (chosen.length < count) {
    const slot = pool[Math.floor(rand() * pool.length)];
    if (!chosen.includes(slot)) {
      chosen.push(slot);
    }
  }
  const rubbleCount = rubble
    ? Math.floor(between(rand, scatter.rubbleCount[0], scatter.rubbleCount[1] + 1))
    : 0;
  const placedAt: { x: number; y: number; r: number }[] = [];
  const fallen: Placed[] = [];
  for (const slot of [...chosen, ...Array.from({ length: rubbleCount }, () => rubble!)]) {
    const part = statuePart(slot.parts[Math.floor(rand() * slot.parts.length)]);
    const grow = (slot.size ?? 1) * (1 + between(rand, -1, 1) * (slot.scale ?? 0));
    const r = pieceRadius(part.width, part.height) * grow;
    // A few tries for a place clear of the pieces already lying there; the last one is taken anyway.
    let at = FIGURE_CENTRE;
    for (let attempt = 0; attempt < 12; attempt++) {
      const angle = rand() * Math.PI * 2;
      const distance = Math.sqrt(rand()) * Math.max(0, bound - r);
      at = {
        x: FIGURE_CENTRE.x + Math.cos(angle) * distance,
        y: FIGURE_CENTRE.y + Math.sin(angle) * distance,
      };
      if (placedAt.every((p) => Math.hypot(p.x - at.x, p.y - at.y) > (p.r + r) * 0.85)) {
        break;
      }
    }
    placedAt.push({ ...at, r });
    fallen.push({
      slot: slot.name,
      part: part.id,
      transform: placing(part.pivot, at, rand() * Math.PI * 2, grow, false),
      layer: slot.layer,
    });
  }
  fallen.sort((a, b) => a.layer - b.layer);
  return { parts: [], fallen };
}
