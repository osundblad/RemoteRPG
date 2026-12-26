import { hexesWithin } from '../core/hexes';
import { GRASSLAND, HILLS, isWater, NO_VEGETATION } from './land-kinds';
import { HexLand, Layer, USUAL_HEIGHT } from './land';
import { LandGrid } from './land-grid';

/** What the GM paints: the land (terrain and vegetation together), how high it is, rivers or roads. */
export type PaintWhat = 'land' | 'height' | 'river' | 'road';

/** How: with the brush, a whole stretch that looks the same, taking up what a hex has, or taking away. */
export type PaintHow = 'brush' | 'fill' | 'pick' | 'erase';

/** What the GM paints with. */
export interface Brush {
  readonly what: PaintWhat;
  readonly how: PaintHow;
  /** How many steps around the pointer the brush reaches: 0, 1 or 2, for 1, 7 or 19 hexes. */
  readonly reach: number;
  /** The terrain to paint; null leaves it as it is. */
  readonly terrain: number | null;
  /** The vegetation to paint; null leaves it as it is. */
  readonly vegetation: number | null;
  /** The height to paint, in meters; null for the usual height of each hex's terrain. */
  readonly height: number | null;
}

/** What the GM has in hand at first: hills to put on the land. */
export const FIRST_BRUSH: Brush = {
  what: 'land',
  how: 'brush',
  reach: 1,
  terrain: HILLS,
  vegetation: GRASSLAND,
  height: null,
};

/** The ways that go with what is painted: rivers and roads are drawn or taken away, the land has no eraser. */
export const HOW: Readonly<Record<PaintWhat, readonly PaintHow[]>> = {
  land: ['brush', 'fill', 'pick'],
  height: ['brush', 'fill', 'pick'],
  river: ['brush', 'erase'],
  road: ['brush', 'erase'],
};

/** The layers each kind of painting changes. */
export const LAYERS: Readonly<Record<PaintWhat, readonly Layer[]>> = {
  land: ['terrain', 'vegetation'],
  height: ['altitude'],
  river: ['lines'],
  road: ['lines'],
};

/** A hex painted with the brush: the same when the brush leaves it as it is. Vegetation never goes on water. */
export function painted(land: HexLand, brush: Brush): HexLand {
  if (brush.what === 'height') {
    return { ...land, altitude: brush.height ?? USUAL_HEIGHT };
  }
  const terrain = brush.terrain ?? land.terrain;
  return {
    ...land,
    terrain,
    vegetation: isWater(terrain) ? NO_VEGETATION : (brush.vegetation ?? land.vegetation),
  };
}

/** The brush with what a hex has in hand, ready to paint it elsewhere. */
export function pickedUp(land: HexLand, brush: Brush): Brush {
  return brush.what === 'height'
    ? { ...brush, how: 'brush', height: land.altitude === USUAL_HEIGHT ? null : land.altitude }
    : { ...brush, how: 'brush', terrain: land.terrain, vegetation: land.vegetation };
}

/** The hexes the brush covers with its middle on {@code index}. */
export function covered(grid: LandGrid, index: number, reach: number): number[] {
  return hexesWithin(grid.hex(index), reach)
    .map((hex) => grid.index(hex))
    .filter((hex) => hex >= 0);
}

/** The hexes that look the same as {@code index} and hang together with it. */
export function alike(grid: LandGrid, at: (index: number) => HexLand, index: number): number[] {
  const look = at(index);
  const same = (land: HexLand) =>
    land.terrain === look.terrain &&
    land.vegetation === look.vegetation &&
    land.altitude === look.altitude;
  const found = new Set([index]);
  for (const hex of found) {
    for (const next of covered(grid, hex, 1)) {
      if (!found.has(next) && same(at(next))) {
        found.add(next); // the loop goes on with it
      }
    }
  }
  return [...found];
}
