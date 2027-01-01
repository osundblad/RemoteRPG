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
  /** The roads along the inside of each hex's six sides, a bit for each side (see travel/land-grid). */
  sideRoads?: string;
  /** A bit for each hex, the lowest of a byte first. */
  explored: string;
  /** Likewise: the hexes the GM has painted; missing for the players, who are not told. */
  painted?: string;
  /** What the GM paints the map over; missing for none, and for the players. */
  picture?: TravelPicture | null;
  /** The parties on it, the one with the PCs in no other first; for the players those they know. */
  parties: TravelParty[];
  /** The places on it; for the players those they know. */
  sites: TravelSite[];
  /** What the GM has chosen for the map; missing for the players. */
  rules?: TravelRules;
  /** How long the hexes take, for the players; the GM's are in the rules. */
  times?: TravelTimes;
  /** The routes the players suggest. */
  suggestions?: TravelSuggestion[];
}

/** The picture a GM paints a travel map over, which only the GMs see. */
export interface TravelPicture {
  /** One of the campaign's pictures; null, in a change, for none. */
  imageId: string | null;
  /** Board pixels for each of the picture's. */
  scale: number;
  /** Where its top left corner lies on the board. */
  x: number;
  y: number;
}

/** How the party travels: over land, or over water from one shore to another. */
export type TravelWay = 'FOOT' | 'BOAT';

/** Where a player suggests that a party goes: the hexes after the one it is in, in order. */
export interface TravelSuggestion {
  participantId: string;
  partyId: string;
  hexes: number[];
  way: TravelWay;
}

/** The terrains that slow the party, by the server's names, and what grows that may. */
export type SlowTerrain = 'HILLS' | 'MOUNTAINS' | 'PEAKS';
export type SlowVegetation =
  'FARMLAND' | 'FOREST' | 'CONIFERS' | 'JUNGLE' | 'MARSH' | 'DESERT' | 'TUNDRA' | 'ICE';

/** How long the hexes of a travel map take. */
export interface TravelTimes {
  /** A plain hex on foot, and any by boat, in minutes. */
  hexMinutes: number;
  waterMinutes: number;
  /** How far it is across a hex, in kilometers. */
  hexKm: number;
  /** In percent of a plain hex; a hex takes the one times the other. */
  terrain: Partial<Record<SlowTerrain, number>>;
  vegetation: Partial<Record<SlowVegetation, number>>;
}

/** Whom a party is of: the players' PCs, or NPCs, which the GM alone moves and which keep no time. */
export type TravelPartyKind = 'PLAYERS' | 'NPC';

/** A party on a travel map: one marker for all in it. */
export interface TravelParty {
  id: string;
  kind: TravelPartyKind;
  /** The number of its hex; null until the GM has placed it. */
  hex: number | null;
  name: string;
  /** Its picture; null for the ordinary sign. */
  imageId: string | null;
  /** Whether the players do not know of it, as they may not of NPCs; they are never sent such a one. */
  hidden: boolean;
  /** How many seconds it is behind the in-game time; null for the players. */
  behind: number | null;
  /** The characters in it; none for the first party, which has those in no other, and for the players. */
  members: string[];
  /** For the players, who are not told the characters: the players whose PCs are in it. */
  players?: string[] | null;
  /** For the players: the PCs and NPCs kept on the travel map that are in it and that they see; none for the first. */
  tokens?: string[] | null;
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
  | 'SHIPWRECK'
  | 'LANDMARK';

/** A place on a travel map; a hex has one at most. */
export interface TravelSite {
  id: string;
  hex: number;
  /** Where in its hex: 0 for the middle, 1 to 6 for a corner (see travel/site-places). */
  place: number;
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
  /** How many hexes around a party are explored as it comes to a hex. */
  exploredAround: number;
  times: TravelTimes;
  /** What the party may meet on the way, one at most for each kind of hex. */
  encounters: TravelEncounter[];
  /** The server's name of the terrain the map was made of; none for a map from before it was kept. */
  base?: string | null;
}

/**
 * What the party may meet in some hexes: those of a terrain, those where something grows, or (neither) anywhere. In a
 * hex what grows there goes before the terrain, and that before anywhere.
 */
export interface TravelEncounter {
  terrain: string | null;
  vegetation: string | null;
  /** How likely it is in each hex, from 1 to 100. */
  percent: number;
  /** The table that says what it is, and its table project; both null for none. */
  projectId: string | null;
  table: string | null;
}

/** What changed on a travel map: what is missing stayed as it was. */
export interface TravelChange {
  hexes?: TravelHexes;
  /** The numbers of the hexes explored now, and of those that no longer are. */
  explored?: number[];
  unexplored?: number[];
  /** Parties that are new, or as they are now. */
  parties?: TravelParty[];
  /** The ids of the parties that are gone. */
  partiesGone?: string[];
  /** Sites that are new, or as they are now. */
  sites?: TravelSite[];
  /** The ids of the sites that are gone. */
  sitesGone?: string[];
  rules?: TravelRules;
  times?: TravelTimes;
  /** The routes some players suggest now, in place of what each suggested before. */
  suggestions?: TravelSuggestion[];
  /** The ids of the players who no longer suggest one. */
  suggestionsGone?: string[];
  /** What the GM paints the map over now. */
  picture?: TravelPicture;
}

/** New values for some hexes of a travel map, by their numbers; a layer left out stays as it is. */
export interface TravelHexes {
  hexes: number[];
  terrain?: string;
  vegetation?: string;
  altitude?: string;
  lines?: string;
  sideRoads?: string;
  /** Whether the GM has painted them, a byte for each. */
  painted?: string;
}

/** The travel map to make. */
export interface NewTravelMap {
  columns: number;
  rows: number;
  shape: Exclude<GridShape, 'SQUARES'>;
  /** The terrain it is all of at first. */
  terrain: 'SEA' | 'PLAIN';
  /** What it is to be painted over. */
  picture?: TravelPicture;
}
