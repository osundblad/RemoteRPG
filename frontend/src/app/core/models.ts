/*
 * The shapes the server sends and takes, kept by domain in models/ and re-exported here, so the rest of the app imports
 * them from one place.
 */
export * from './models/admin';
export * from './models/board';
export * from './models/combat';
export * from './models/creatures';
export * from './models/distances';
export * from './models/events';
export * from './models/clocks';
export * from './models/handouts';
export * from './models/discord';
export * from './models/images';
export * from './models/past-sessions';
export * from './models/resources';
export * from './models/rolls';
export * from './models/schedule';
export * from './models/session';
export * from './models/sheet';
export * from './models/site-notice';
export * from './models/table';
export * from './models/travel';

/**
 * How to import a Universal VTT file (dd2vtt): whether its obstacles come too, as locked objects, whether the
 * walls on the map (and objects that are nothing but obstacles) stay, the color (#rrggbb) its walls are drawn in, whether its lights come too, and whether those on the map stay then.
 */
/** How a Universal VTT file becomes a new map: with its obstacles and lights or not, and the color of its walls. */
export interface VttImportOptions {
  obstacles: boolean;
  color: string;
  lights: boolean;
}

/** Whether a map is dark, and how it looks and what the PCs see then (see {@link MapInfo}). */
export interface MapLight {
  dark: boolean;
  ambientLight: string;
  ambientSight: number;
  bakedLighting: boolean;
}

/** A file a map is exported as: RemoteRPG's own, or Universal VTT (dd2vtt). */
export type MapFileFormat = 'rrpg' | 'vtt';

/** How to export a map; which options count depends on the format. */
export interface MapExportOptions {
  format: MapFileFormat;
  /** RemoteRPG: the NPCs and the PCs on it, without their sheets. */
  npcs: boolean;
  pcs: boolean;
  /** Universal VTT: what its picture holds besides the background and the revealed objects. */
  hidden: boolean;
  roofs: boolean;
  drawings: boolean;
  pixelsPerSquare: number;
  /** The type of its picture. */
  picture: 'image/png' | 'image/jpeg';
}

/** A map as a Universal VTT file holds it, but for its picture and how many pixels of it a square is. */
export interface VttDocument {
  resolution: { map_origin: VttPoint; map_size: VttPoint };
  [member: string]: unknown;
}

/** A place in squares. */
export interface VttPoint {
  x: number;
  y: number;
}

/** What importing a Universal VTT file put on a map, and how many lights had no place on it. */
export interface VttImported {
  walls: number;
  obstacles: number;
  doors: number;
  windows: number;
  lights: number;
  lightsLeftOut: number;
}
