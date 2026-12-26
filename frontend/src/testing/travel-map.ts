import { hexesOf, HexLand, USUAL_HEIGHT } from '../app/travel/land';
import { NO_VEGETATION, PLAIN } from '../app/travel/land-kinds';
import { TravelMap, TravelSite } from '../app/core/models';

/** A hex of plain land with nothing on it. */
export const PLAIN_LAND: HexLand = {
  terrain: PLAIN,
  vegetation: NO_VEGETATION,
  altitude: USUAL_HEIGHT,
  lines: 0,
};

/** A travel map as the server sends it to the GM: all plain, but for the hexes given by their numbers. */
export function travelMap(
  hexes: Record<number, Partial<HexLand>> = {},
  columns = 8,
  rows = 6,
): TravelMap {
  const land = new Map(
    Array.from({ length: columns * rows }, (_, i) => [i, { ...PLAIN_LAND, ...hexes[i] }] as const),
  );
  const { terrain, vegetation, altitude, lines } = hexesOf(land, [
    'terrain',
    'vegetation',
    'altitude',
    'lines',
  ]);
  return {
    columns,
    rows,
    terrain: terrain!,
    vegetation: vegetation!,
    altitude: altitude!,
    lines: lines!,
    explored: btoa('\0'.repeat(Math.ceil((columns * rows) / 8))),
    party: { hex: null, name: 'The party', imageId: null },
    sites: [],
    rules: { exploredAround: 1 },
  };
}

/** A site as the server sends it to the GM: a village called Weis in the first hex, with these fields. */
export function travelSite(fields: Partial<TravelSite> = {}): TravelSite {
  return {
    id: 'weis',
    hex: 0,
    type: 'VILLAGE',
    name: 'Weis',
    playerText: '',
    gmText: '',
    hidden: false,
    localMapId: null,
    ...fields,
  };
}
