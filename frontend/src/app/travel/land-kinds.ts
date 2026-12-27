import type { SlowTerrain, SlowVegetation } from '../core/models';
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
  /** The server's name of it. */
  readonly id: string;
  readonly name: string;
}

/** A terrain, and how high its hexes are, in meters, unless the GM says otherwise. */
export interface Terrain extends LandKind {
  /** The server's name of one that slows the party. */
  readonly key?: SlowTerrain;
  readonly usualHeight: number;
}

export const TERRAINS: readonly Terrain[] = [
  { code: SEA, id: 'SEA', name: 'Sea', usualHeight: 0 },
  { code: LAKE, id: 'LAKE', name: 'Lake', usualHeight: 100 },
  { code: PLAIN, id: 'PLAIN', name: 'Plain', usualHeight: 100 },
  { code: HILLS, id: 'HILLS', name: 'Hills', key: 'HILLS', usualHeight: 400 },
  { code: MOUNTAINS, id: 'MOUNTAINS', name: 'Mountains', key: 'MOUNTAINS', usualHeight: 1500 },
  { code: PEAKS, id: 'PEAKS', name: 'Peaks', key: 'PEAKS', usualHeight: 3000 },
];

/** What grows, and the server's name of what may slow the party. */
export interface Vegetation extends LandKind {
  readonly key?: SlowVegetation;
}

export const VEGETATIONS: readonly Vegetation[] = [
  { code: NO_VEGETATION, id: 'NONE', name: 'None' },
  { code: GRASSLAND, id: 'GRASSLAND', name: 'Grassland' },
  { code: FARMLAND, id: 'FARMLAND', name: 'Farmland', key: 'FARMLAND' },
  { code: FOREST, id: 'FOREST', name: 'Broadleaf forest', key: 'FOREST' },
  { code: CONIFERS, id: 'CONIFERS', name: 'Conifer forest', key: 'CONIFERS' },
  { code: JUNGLE, id: 'JUNGLE', name: 'Jungle', key: 'JUNGLE' },
  { code: MARSH, id: 'MARSH', name: 'Marsh', key: 'MARSH' },
  { code: DESERT, id: 'DESERT', name: 'Desert', key: 'DESERT' },
  { code: TUNDRA, id: 'TUNDRA', name: 'Tundra', key: 'TUNDRA' },
  { code: ICE, id: 'ICE', name: 'Ice', key: 'ICE' },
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
