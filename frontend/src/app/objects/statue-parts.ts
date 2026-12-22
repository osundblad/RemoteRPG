/**
 * The parts statues are put together from: pictures in public/statue-parts (SVG drawn by tools/statue-parts, or any
 * PNG or WebP painted for it), and where each one attaches. Every part faces down (south) and is lit from the top left;
 * a part that takes the statue's material is drawn in grays (white for lit stone, black for ink).
 *
 * Coordinates are in a part's own units: figure parts (bodies, arms, shoulders, wings) share one 200 by 200 space with
 * the figure's center at (100, 100), so they fit together as drawn; heads and held things have small boxes of their own.
 */

import type { Point } from './shapes';

/** A point in a part's units. */
export type PartPoint = Point;

/** One part: its picture, its size, the point it attaches by and the joints other parts attach to. */
export interface StatuePart {
  id: string;
  /** The picture's file in public/statue-parts. */
  file: string;
  /** The part's size in its units; the picture is stretched to it, whatever its pixel size. */
  width: number;
  height: number;
  /** The point that goes on the joint the part attaches to, and that it turns about. */
  pivot: PartPoint;
  /** Joints other parts attach to, by name: neck, shoulderR, hand and so on. */
  sockets?: Readonly<Record<string, PartPoint>>;
  /** False for a part whose colors stay as painted (gold inlay, painted cloth); true or left out to take the material. */
  tint?: boolean;
  /** For a held thing that can snap: the stretch along it (in y, its units) where it may break. */
  snap?: readonly [number, number];
}

/** The figure's center in the figure parts' shared space. */
export const FIGURE_CENTER: PartPoint = { x: 100, y: 100 };
/** The width of the figure parts' shared space, in units. */
export const FIGURE_UNITS = 200;

const figurePart = (
  id: string,
  pivot: PartPoint = FIGURE_CENTER,
  sockets?: Record<string, PartPoint>,
): StatuePart => ({ id, file: `${id}.svg`, width: 200, height: 200, pivot, sockets });

const head = (id: string): StatuePart => ({
  id,
  file: `${id}.svg`,
  width: 60,
  height: 60,
  pivot: { x: 30, y: 30 },
});

const held = (
  id: string,
  width: number,
  height: number,
  grip: PartPoint,
  snap?: [number, number],
): StatuePart => ({ id, file: `${id}.svg`, width, height, pivot: grip, snap });

/** The joints of a robed body: the robe, the royal mantle. */
const ROBED = {
  center: FIGURE_CENTER,
  neck: { x: 100, y: 86 },
  shoulderR: { x: 52, y: 90 },
  shoulderL: { x: 148, y: 90 },
  front: { x: 100, y: 126 },
  backR: { x: 80, y: 84 },
  backL: { x: 120, y: 84 },
};

export const STATUE_PARTS: readonly StatuePart[] = [
  figurePart('body-armour', FIGURE_CENTER, {
    ...ROBED,
    shoulderR: { x: 58, y: 92 },
    shoulderL: { x: 142, y: 92 },
  }),
  figurePart('body-robe', FIGURE_CENTER, ROBED),
  figurePart('body-royal', FIGURE_CENTER, ROBED),
  figurePart('pauldrons'),
  figurePart('arm-plate-forward', { x: 58, y: 92 }, { hand: { x: 62, y: 120 } }),
  figurePart('arm-plate-in', { x: 58, y: 92 }, { hand: { x: 90, y: 123 } }),
  figurePart('arm-sleeve-forward', { x: 52, y: 90 }, { hand: { x: 57, y: 132 } }),
  figurePart('arm-sleeve-in', { x: 52, y: 90 }, { hand: { x: 94, y: 124 } }),
  figurePart('wing', { x: 80, y: 84 }),
  head('helm-visor'),
  head('helm-great'),
  head('hood'),
  head('head-tonsure'),
  head('head-crown'),
  head('head-long-hair'),
  { id: 'neck-stump', file: 'neck-stump.svg', width: 30, height: 30, pivot: { x: 15, y: 15 } },
  figurePart('bust-toga', FIGURE_CENTER, { center: FIGURE_CENTER, neck: { x: 100, y: 90 } }),
  figurePart('bust-armour', FIGURE_CENTER, { center: FIGURE_CENTER, neck: { x: 100, y: 90 } }),
  { id: 'bust-curls', file: 'bust-curls.svg', width: 100, height: 100, pivot: { x: 50, y: 50 } },
  {
    id: 'bust-bearded',
    file: 'bust-bearded.svg',
    width: 100,
    height: 100,
    pivot: { x: 50, y: 50 },
  },
  { ...figurePart('giant-face', FIGURE_CENTER, { center: FIGURE_CENTER }), snap: [150, 176] },
  {
    ...figurePart('giant-face-hooded', FIGURE_CENTER, { center: FIGURE_CENTER }),
    snap: [156, 182],
  },
  figurePart('face-crown'),
  figurePart('lion-body', FIGURE_CENTER, {
    center: FIGURE_CENTER,
    neck: { x: 100, y: 118 },
    tail: { x: 100, y: 34 },
  }),
  { id: 'lion-head', file: 'lion-head.svg', width: 100, height: 100, pivot: { x: 50, y: 50 } },
  figurePart('lion-tail', { x: 100, y: 34 }),
  figurePart('gargoyle-body', FIGURE_CENTER, {
    center: FIGURE_CENTER,
    neck: { x: 100, y: 120 },
    backR: { x: 82, y: 70 },
    backL: { x: 118, y: 70 },
  }),
  head('gargoyle-head'),
  figurePart('bat-wing', { x: 80, y: 80 }),
  figurePart('dragon-body', FIGURE_CENTER, {
    center: FIGURE_CENTER,
    neck: { x: 102, y: 152 },
    tail: { x: 100, y: 40 },
    backR: { x: 88, y: 94 },
    backL: { x: 112, y: 94 },
  }),
  { id: 'dragon-head', file: 'dragon-head.svg', width: 100, height: 100, pivot: { x: 50, y: 22 } },
  figurePart('dragon-tail', { x: 100, y: 40 }),
  figurePart('serpent-coil', FIGURE_CENTER, { center: FIGURE_CENTER, neck: { x: 100, y: 138 } }),
  { id: 'serpent-head', file: 'serpent-head.svg', width: 60, height: 60, pivot: { x: 30, y: 24 } },
  { id: 'piece-hand', file: 'piece-hand.svg', width: 100, height: 100, pivot: { x: 50, y: 50 } },
  { id: 'piece-foot', file: 'piece-foot.svg', width: 100, height: 100, pivot: { x: 50, y: 52 } },
  {
    id: 'piece-forearm',
    file: 'piece-forearm.svg',
    width: 60,
    height: 120,
    pivot: { x: 30, y: 60 },
  },
  { id: 'piece-chunk', file: 'piece-chunk.svg', width: 40, height: 40, pivot: { x: 20, y: 20 } },
  held('sword', 30, 80, { x: 15, y: 7 }, [24, 64]),
  held('greatsword', 40, 116, { x: 20, y: 10 }, [32, 96]),
  held('spear', 24, 122, { x: 12, y: 40 }, [50, 90]),
  held('mace', 34, 86, { x: 17, y: 8 }, [20, 56]),
  held('axe', 52, 86, { x: 16, y: 8 }, [20, 50]),
  held('staff', 36, 118, { x: 18, y: 30 }, [40, 96]),
  held('sceptre', 26, 66, { x: 13, y: 8 }, [16, 42]),
  held('book', 52, 40, { x: 26, y: 20 }),
  held('shield-kite', 48, 62, { x: 24, y: 22 }),
  held('shield-round', 54, 54, { x: 27, y: 27 }),
];

const BY_ID = new Map(STATUE_PARTS.map((p) => [p.id, p]));

/** The part with the given id; throws for an unknown one (the templates only name parts in the catalog). */
export function statuePart(id: string): StatuePart {
  const part = BY_ID.get(id);
  if (!part) {
    throw new Error(`No statue part "${id}"`);
  }
  return part;
}
