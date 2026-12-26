import type { GridShape } from './session';

/** What a map is for: a place with tokens and walls, or a land the whole party travels over as one. */
export type MapKind = 'BOARD' | 'TRAVEL';

/**
 * What is on a travel map: its hexes row by row, each layer as Base64 bytes (see travel/land). For the players a hex
 * they have not explored has terrain 0 and nothing else but the rivers and roads it shares with an explored one.
 */
export interface TravelMap {
  columns: number;
  rows: number;
  terrain: string;
  vegetation: string;
  /** Two bytes for each hex, the high one first. */
  altitude: string;
  lines: string;
  /** A bit for each hex, the lowest of a byte first. */
  explored: string;
}

/** New values for some hexes of a travel map, by their numbers; a layer left out stays as it is. */
export interface TravelHexes {
  hexes: number[];
  terrain?: string;
  vegetation?: string;
  altitude?: string;
  lines?: string;
}

/** The travel map to make. */
export interface NewTravelMap {
  columns: number;
  rows: number;
  shape: Exclude<GridShape, 'SQUARES'>;
  /** The terrain it is all of at first. */
  terrain: 'SEA' | 'PLAIN';
}
