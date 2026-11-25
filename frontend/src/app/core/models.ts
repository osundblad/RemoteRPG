/*
 * The shapes the server sends and takes, kept by domain in models/ and re-exported here, so the rest of the app imports
 * them from one place.
 */
export * from './models/admin';
export * from './models/board';
export * from './models/events';
export * from './models/images';
export * from './models/rolls';
export * from './models/session';
export * from './models/sheet';

/**
 * How to import a Universal VTT file (dd2vtt): whether its obstacles become walls too, whether the walls on the map stay,
 * and the color (#rrggbb) its walls are drawn in.
 */
export interface VttImportOptions {
  obstacles: boolean;
  keepWalls: boolean;
  color: string;
}

/** What importing a Universal VTT file put on a map; {@code lights} is how many lights were left out. */
export interface VttImported {
  walls: number;
  obstacleWalls: number;
  doors: number;
  lights: number;
}
