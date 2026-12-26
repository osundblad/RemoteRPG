import { HexLand, USUAL_HEIGHT } from './land';

/** The terrains, by the byte they are sent as; 0 is a hex the players have not explored. */
export const UNEXPLORED = 0;
export const SEA = 1;
export const LAKE = 2;
export const PLAIN = 3;
export const HILLS = 4;
export const MOUNTAINS = 5;
export const PEAKS = 6;

/** The vegetations, by the byte they are sent as. */
export const NO_VEGETATION = 0;
export const GRASSLAND = 1;
export const FARMLAND = 2;
export const FOREST = 3;
export const CONIFERS = 4;
export const JUNGLE = 5;
export const MARSH = 6;
export const DESERT = 7;
export const TUNDRA = 8;
export const ICE = 9;

/** A terrain or vegetation to paint with. */
export interface LandKind {
  readonly code: number;
  readonly name: string;
}

/** A terrain, and how high its hexes are, in meters, unless the GM says otherwise. */
export interface Terrain extends LandKind {
  readonly usualHeight: number;
}

export const TERRAINS: readonly Terrain[] = [
  { code: SEA, name: 'Sea', usualHeight: 0 },
  { code: LAKE, name: 'Lake', usualHeight: 100 },
  { code: PLAIN, name: 'Plain', usualHeight: 100 },
  { code: HILLS, name: 'Hills', usualHeight: 400 },
  { code: MOUNTAINS, name: 'Mountains', usualHeight: 1500 },
  { code: PEAKS, name: 'Peaks', usualHeight: 3000 },
];

export const VEGETATIONS: readonly LandKind[] = [
  { code: NO_VEGETATION, name: 'None' },
  { code: GRASSLAND, name: 'Grassland' },
  { code: FARMLAND, name: 'Farmland' },
  { code: FOREST, name: 'Broadleaf forest' },
  { code: CONIFERS, name: 'Conifer forest' },
  { code: JUNGLE, name: 'Jungle' },
  { code: MARSH, name: 'Marsh' },
  { code: DESERT, name: 'Desert' },
  { code: TUNDRA, name: 'Tundra' },
  { code: ICE, name: 'Ice' },
];

/** How far above and below the sea a hex may be, in meters. */
export const MAX_HEIGHT = 12_000;

/** Whether nothing grows there: vegetation is not painted on water. */
export function isWater(terrain: number): boolean {
  return terrain === SEA || terrain === LAKE;
}

/** How high a hex is, in meters. */
export function heightOf(land: Pick<HexLand, 'terrain' | 'altitude'>): number {
  return land.altitude === USUAL_HEIGHT
    ? (TERRAINS.find((t) => t.code === land.terrain)?.usualHeight ?? 0)
    : land.altitude;
}
