import { hexesOf, HexLand, USUAL_HEIGHT } from '../app/travel/land';
import { NO_VEGETATION, PLAIN } from '../app/travel/land-kinds';
import { TravelMap, TravelParty, TravelSite, TravelTimes } from '../app/core/models';

/** A hex of plain land with nothing on it. */
export const PLAIN_LAND: HexLand = {
  terrain: PLAIN,
  vegetation: NO_VEGETATION,
  altitude: USUAL_HEIGHT,
  lines: 0,
  sideRoads: 0,
  painted: 1,
};

/** How long the hexes take unless the GM says otherwise, as the server's TravelTimes.DEFAULT. */
export const TRAVEL_TIMES: TravelTimes = {
  hexMinutes: 120,
  waterMinutes: 60,
  hexKm: 10,
  terrain: { HILLS: 150, MOUNTAINS: 300, PEAKS: 400 },
  vegetation: {
    ...{ FARMLAND: 100, FOREST: 150, CONIFERS: 150, JUNGLE: 200 },
    ...{ MARSH: 200, DESERT: 150, TUNDRA: 100, ICE: 200 },
  },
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
  const { terrain, vegetation, altitude, lines, sideRoads } = hexesOf(land, [
    'terrain',
    'vegetation',
    'altitude',
    'lines',
    'sideRoads',
  ]);
  const painted = new Uint8Array(Math.ceil((columns * rows) / 8));
  land.forEach((hex, i) => (painted[i >> 3] |= hex.painted << (i & 7)));
  return {
    columns,
    rows,
    terrain: terrain!,
    vegetation: vegetation!,
    altitude: altitude!,
    lines: lines!,
    sideRoads: sideRoads!,
    painted: btoa(String.fromCharCode(...painted)),
    picture: null,
    explored: btoa('\0'.repeat(Math.ceil((columns * rows) / 8))),
    parties: [travelParty()],
    sites: [],
    rules: { exploredAround: 1, times: TRAVEL_TIMES, encounters: [] },
  };
}

/** A site as the server sends it to the GM: a village called Weis in the first hex, with these fields. */
export function travelSite(fields: Partial<TravelSite> = {}): TravelSite {
  return {
    id: 'weis',
    hex: 0,
    place: 0,
    type: 'VILLAGE',
    name: 'Weis',
    playerText: '',
    gmText: '',
    hidden: false,
    localMapId: null,
    ...fields,
  };
}

/** A party as the server sends it to the GM: the first one of the map m1, on no hex yet, with these fields. */
export function travelParty(fields: Partial<TravelParty> = {}): TravelParty {
  return {
    ...{ id: 'm1', kind: 'PLAYERS', hex: null, name: 'The party', imageId: null },
    ...{ hidden: false, behind: 0, members: [] },
    ...fields,
  };
}
