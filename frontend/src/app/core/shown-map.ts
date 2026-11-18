/**
 * The map each campaign last showed in this browser (localStorage, shared by its tabs), so coming back to the board
 * shows the map that was left: from the tables or the settings, after a reload, or from the object generator, which
 * opens in a tab of its own.
 */
const SHOWN_MAP_KEY = 'rrpg.shownMaps';

function shownMaps(): Record<string, string> {
  try {
    const maps: unknown = JSON.parse(localStorage.getItem(SHOWN_MAP_KEY) ?? '{}');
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
    localStorage.setItem(SHOWN_MAP_KEY, JSON.stringify({ ...shownMaps(), [sessionId]: mapId }));
  } catch {
    // Without storage the board just opens on the first map.
  }
}
