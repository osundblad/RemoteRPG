import { GRASSLAND, growsOn, HILLS, isWater, NO_VEGETATION, PLAIN, TERRAINS } from './land-kinds';
import { HexLand, Layer, USUAL_HEIGHT } from './land';
import { LandGrid } from './land-grid';

/**
 * What the GM paints: the land (terrain and vegetation together), how high it is, rivers or roads; or the sites, which
 * are put down, dragged and taken away.
 */
export type PaintWhat = 'land' | 'height' | 'river' | 'road' | 'site';

/** How: with the brush, a whole stretch that looks the same, taking up what a hex has, or taking away. */
export type PaintHow = 'brush' | 'fill' | 'pick' | 'erase';

/** How a road runs: through the hexes, or along their sides, on the bank of a river it was begun on. */
export type RoadWay = 'through' | 'sides';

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
  /** Whether a road is drawn from middle to middle through the hexes, or along their sides. */
  readonly road: RoadWay;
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
  road: 'through',
  height: null,
};

/** The ways that go with what is painted. All have the eraser, which the end-line key takes while it is held. */
export const HOW: Readonly<Record<PaintWhat, readonly PaintHow[]>> = {
  land: ['brush', 'fill', 'pick', 'erase'],
  height: ['brush', 'fill', 'pick', 'erase'],
  river: ['brush', 'erase'],
  road: ['brush', 'erase'],
  site: ['brush', 'erase'],
};

/** The layers each kind of painting changes. */
export const LAYERS: Readonly<Record<PaintWhat, readonly Layer[]>> = {
  land: ['terrain', 'vegetation', 'sideRoads', 'painted'],
  height: ['altitude'],
  river: ['lines'],
  road: ['lines', 'sideRoads'],
  site: [],
};

/** What a hex is before anything is painted on it. */
export type BareLand = Pick<HexLand, 'terrain' | 'vegetation'>;

/**
 * What the hexes of a map are where the GM has painted nothing: of the terrain it was made of, by the server's name. A
 * map from before that was kept is as its hexes not painted yet, or plain when all are.
 */
export function bareLand(
  base: string | null | undefined,
  size: number,
  at: (index: number) => HexLand,
): BareLand {
  const made = TERRAINS.find((terrain) => terrain.id === base);
  if (made) {
    return { terrain: made.code, vegetation: NO_VEGETATION };
  }
  for (let hex = 0; hex < size; hex++) {
    const { painted, terrain, vegetation } = at(hex);
    if (!painted) {
      return { terrain, vegetation };
    }
  }
  return { terrain: PLAIN, vegetation: NO_VEGETATION };
}

/** A hex with what the brush paints taken away: its land as before it was painted, or its height the usual one. */
export function erased(land: HexLand, what: PaintWhat, bare: BareLand): HexLand {
  return what === 'height'
    ? { ...land, altitude: USUAL_HEIGHT }
    : { ...land, ...bare, sideRoads: isWater(bare.terrain) ? 0 : land.sideRoads, painted: 0 };
}

/**
 * A hex painted with the brush: the same when the brush leaves it as it is, but that it counts as painted. Vegetation
 * that does not go with the terrain is left out, and roads along the sides never go on water.
 */
export function painted(land: HexLand, brush: Brush): HexLand {
  if (brush.what === 'height') {
    return { ...land, altitude: brush.height ?? USUAL_HEIGHT };
  }
  const terrain = brush.terrain ?? land.terrain;
  return {
    ...land,
    terrain,
    vegetation: vegetationOn(terrain, land, brush),
    sideRoads: isWater(terrain) ? 0 : land.sideRoads,
    painted: 1,
  };
}

/** What the brush leaves growing in a hex that becomes the terrain. */
function vegetationOn(terrain: number, land: HexLand, brush: Brush): number {
  const wanted = brush.vegetation ?? land.vegetation;
  if (growsOn(terrain, wanted)) {
    return wanted;
  }
  // Painting vegetation alone passes by the hexes it does not go with.
  return brush.terrain === null ? land.vegetation : NO_VEGETATION;
}

/** The brush with what a hex has in hand, ready to paint it elsewhere. */
export function pickedUp(land: HexLand, brush: Brush): Brush {
  return brush.what === 'height'
    ? { ...brush, how: 'brush', height: land.altitude === USUAL_HEIGHT ? null : land.altitude }
    : { ...brush, how: 'brush', terrain: land.terrain, vegetation: land.vegetation };
}

/**
 * The hexes that look the same as {@code index} and hang together with it; with {@code overPicture} those painted and
 * those not, which show the picture under the map, do not look the same.
 */
export function alike(
  grid: LandGrid,
  at: (index: number) => HexLand,
  index: number,
  overPicture = false,
): number[] {
  const look = at(index);
  const same = (land: HexLand) =>
    land.terrain === look.terrain &&
    land.vegetation === look.vegetation &&
    land.altitude === look.altitude &&
    (!overPicture || land.painted === look.painted);
  const found = new Set([index]);
  for (const hex of found) {
    for (const next of grid.around(hex, 1)) {
      if (!found.has(next) && same(at(next))) {
        found.add(next); // the loop goes on with it
      }
    }
  }
  return [...found];
}
