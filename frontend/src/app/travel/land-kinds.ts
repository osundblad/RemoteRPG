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
export const SHALLOWS = 7;
/** Sea with islands in it, on which something may grow. */
export const ARCHIPELAGO = 8;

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
/** On water alone. */
export const REEF = 10;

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

/** In the order they are offered. */
export const TERRAINS: readonly Terrain[] = [
  { code: SEA, id: 'SEA', name: 'Sea', usualHeight: 0 },
  { code: SHALLOWS, id: 'SHALLOWS', name: 'Shallow sea', usualHeight: 0 },
  { code: ARCHIPELAGO, id: 'ARCHIPELAGO', name: 'Archipelago', usualHeight: 0 },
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
  { code: REEF, id: 'REEF', name: 'Reef' },
];

/** How far above and below the sea a hex may be, in meters. */
export const MAX_HEIGHT = 12_000;

/** Whether a terrain is traveled by boat, and nobody walks there or builds roads. */
export function isWater(terrain: number): boolean {
  return terrain === SEA || terrain === LAKE || terrain === SHALLOWS || terrain === ARCHIPELAGO;
}

/** Whether there is no ground at all, not even that of islands: only a reef may be there. */
export function isOpenWater(terrain: number): boolean {
  return isWater(terrain) && terrain !== ARCHIPELAGO;
}

/** Whether the vegetation goes with the terrain: a reef with any water, what grows on land with land and islands. */
export function growsOn(terrain: number, vegetation: number): boolean {
  return (
    vegetation === NO_VEGETATION || (vegetation === REEF ? isWater(terrain) : !isOpenWater(terrain))
  );
}

/** How high a hex is, in meters. */
export function heightOf(land: Pick<HexLand, 'terrain' | 'altitude'>): number {
  return land.altitude === USUAL_HEIGHT
    ? (TERRAINS.find((t) => t.code === land.terrain)?.usualHeight ?? 0)
    : land.altitude;
}
