import { isRecord } from './plain-values';
import { readJson, writeJson } from './storage';

/**
 * The map each campaign last showed in this browser (localStorage, shared by its tabs), so coming back to the board
 * shows the map that was left: from the tables or the settings, after a reload, or from the object generator, which
 * opens in a tab of its own.
 */
const SHOWN_MAP_KEY = 'rrpg.shownMaps';

function shownMaps(): Record<string, unknown> {
  return readJson(SHOWN_MAP_KEY, isRecord, {});
}

/** The map last shown in the campaign, or null; it may since have been deleted or hidden. */
export function loadShownMap(sessionId: string): string | null {
  const mapId = shownMaps()[sessionId];
  return typeof mapId === 'string' ? mapId : null;
}

/** Remembers the map shown in the campaign; without storage the board just opens on the first map. */
export function saveShownMap(sessionId: string, mapId: string): void {
  writeJson(SHOWN_MAP_KEY, { ...shownMaps(), [sessionId]: mapId });
}
