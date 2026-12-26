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
  party: TravelParty;
  /** The places on it; for the players those they know. */
  sites: TravelSite[];
  /** What the GM has chosen for the map; missing for the players. */
  rules?: TravelRules;
}

/** The party on a travel map: one marker for all. */
export interface TravelParty {
  /** The number of its hex; null until the GM has placed it. */
  hex: number | null;
  name: string;
  /** Its picture; null for the ordinary sign. */
  imageId: string | null;
}

/** What kind of place a site is. */
export type SiteType =
  | 'CITY'
  | 'TOWN'
  | 'VILLAGE'
  | 'CASTLE'
  | 'TEMPLE'
  | 'RUIN'
  | 'CAVE'
  | 'DUNGEON'
  | 'TOWER'
  | 'CAMP'
  | 'PORT'
  | 'LANDMARK';

/** A place on a travel map; a hex has one at most. */
export interface TravelSite {
  id: string;
  hex: number;
  type: SiteType;
  name: string;
  /** Markdown for whoever knows the site. */
  playerText: string;
  /** Markdown for the GM; missing for the players. */
  gmText?: string;
  /** Whether the players do not know of it even when they have explored its hex; they are never sent such a one. */
  hidden: boolean;
  /** The map of the place itself; missing for none, and for the players. */
  localMapId?: string | null;
}

/** What the GM has chosen for a travel map. */
export interface TravelRules {
  /** How many hexes around the party are explored as it comes to a hex. */
  exploredAround: number;
}

/** What changed on a travel map: what is missing stayed as it was. */
export interface TravelChange {
  hexes?: TravelHexes;
  /** The numbers of the hexes explored now, and of those that no longer are. */
  explored?: number[];
  unexplored?: number[];
  party?: TravelParty;
  /** Sites that are new, or as they are now. */
  sites?: TravelSite[];
  /** The ids of the sites that are gone. */
  sitesGone?: string[];
  rules?: TravelRules;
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
