/**
 * The map each campaign last showed in this browser tab (sessionStorage survives a reload and the other pages), so
 * coming back to the board, for example from the tables or the object generator, shows the map that was left.
 */
const SHOWN_MAP_KEY = 'rrpg.shownMaps';

function shownMaps(): Record<string, string> {
  try {
    const maps: unknown = JSON.parse(sessionStorage.getItem(SHOWN_MAP_KEY) ?? '{}');
    return maps && typeof maps === 'object' && !Array.isArray(maps)
      ? (maps as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

/** The map last shown in the campaign, or null; it may since have been deleted or hidden. */
export function loadShownMap(sessionId: string): string | null {
  const mapId = shownMaps()[sessionId];
  return typeof mapId === 'string' ? mapId : null;
}

export function saveShownMap(sessionId: string, mapId: string): void {
  try {
    sessionStorage.setItem(SHOWN_MAP_KEY, JSON.stringify({ ...shownMaps(), [sessionId]: mapId }));
  } catch {
    // Without storage the board just opens on the first map.
  }
}
