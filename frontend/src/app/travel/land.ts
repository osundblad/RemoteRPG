import { withParties } from './parties';
import { TravelChange, TravelHexes, TravelMap } from '../core/models';

/**
 * The land of a travel map as the server keeps it (its TravelMap): the hexes numbered row by row from the top left one
 * (see land-grid), and a byte or two for each in every layer. The board's state needs this, so it is in what the first
 * page loads: what only the board shows is in land-kinds and land-grid.
 */

/** The altitude sent for a hex the GM gave none: its terrain's usual one. */
export const USUAL_HEIGHT = -32768;
/** How many bytes the roads inside a hex take. */
const SIDE_ROAD_BYTES = 3;

/** What is in one hex, as its bytes. */
export interface HexLand {
  readonly terrain: number;
  readonly vegetation: number;
  /** In meters, or {@link USUAL_HEIGHT}. */
  readonly altitude: number;
  /** Its rivers (the lowest three bits) and roads (the next three), each for one of the {@link DIRECTIONS}. */
  readonly lines: number;
  /**
   * The roads inside it, along its six sides and from its corners in to the middle: three bytes on the wire, the first
   * the lowest here, with their bits as roads.ts names them.
   */
  readonly sideRoads: number;
  /** 1 when the GM has painted it, so that it hides the picture under the map, else 0; the players are not told. */
  readonly painted: number;
}

/** The layers a kind of brush paints. */
export type Layer = keyof HexLand;

/** Whether two hexes have the same in them. */
export function sameLand(a: HexLand, b: HexLand): boolean {
  return LAYERS.every((layer) => a[layer] === b[layer]);
}

const LAYERS: readonly Layer[] = [
  'terrain',
  'vegetation',
  'altitude',
  'lines',
  'sideRoads',
  'painted',
];

/** The layers of a land, a value for each hex. */
export class Land {
  private constructor(
    private readonly terrain: Uint8Array,
    private readonly vegetation: Uint8Array,
    private readonly altitude: Uint8Array,
    private readonly lines: Uint8Array,
    private readonly sideRoads: Uint8Array,
    private readonly explored: Uint8Array,
    /** A bit for each hex; null where all count as painted. */
    private readonly paintedBits: Uint8Array | null,
  ) {}

  private static readonly read = new WeakMap<TravelMap, Land>();

  /** The land of a travel map as the server sent it, read once for each. */
  static of(travel: TravelMap): Land {
    let land = Land.read.get(travel);
    if (!land) {
      land = new Land(
        bytesOf(travel.terrain),
        bytesOf(travel.vegetation),
        bytesOf(travel.altitude),
        bytesOf(travel.lines),
        travel.sideRoads
          ? bytesOf(travel.sideRoads)
          : new Uint8Array(SIDE_ROAD_BYTES * travel.columns * travel.rows),
        bytesOf(travel.explored),
        travel.painted ? bytesOf(travel.painted) : null,
      );
      Land.read.set(travel, land);
    }
    return land;
  }

  at(index: number): HexLand {
    return {
      terrain: this.terrain[index],
      vegetation: this.vegetation[index],
      altitude: altitudeAt(this.altitude, index),
      lines: this.lines[index],
      sideRoads:
        this.sideRoads[SIDE_ROAD_BYTES * index] |
        (this.sideRoads[SIDE_ROAD_BYTES * index + 1] << 8) |
        (this.sideRoads[SIDE_ROAD_BYTES * index + 2] << 16),
      painted: this.paintedBits ? bitAt(this.paintedBits, index) : 1,
    };
  }

  /** Whether the players have explored the hex. */
  isExplored(index: number): boolean {
    return bitAt(this.explored, index) === 1;
  }

  /** The travel map with what changed on it; the one given stays as it is. */
  static changed(travel: TravelMap, change: TravelChange): TravelMap {
    let after = change.hexes ? Land.painted(travel, change.hexes) : travel;
    if (change.explored?.length || change.unexplored?.length) {
      const land = Land.of(after);
      const explored = land.explored.slice();
      change.explored?.forEach((hex) => (explored[hex >> 3] |= 1 << (hex & 7)));
      change.unexplored?.forEach((hex) => (explored[hex >> 3] &= ~(1 << (hex & 7))));
      after = { ...after, explored: textOf(explored) };
      Land.read.set(
        after,
        new Land(
          land.terrain,
          land.vegetation,
          land.altitude,
          land.lines,
          land.sideRoads,
          explored,
          land.paintedBits,
        ),
      );
    }
    const ofLand = new Set(['hexes', 'explored', 'unexplored']);
    if (!Object.entries(change).some(([what, value]) => value && !ofLand.has(what))) {
      return after;
    }
    const { parties, partiesGone, sites, sitesGone, rules, times } = change;
    const { suggestions, suggestionsGone, picture } = change;
    const land = Land.of(after);
    const other = new Set([...(sites ?? []).map((site) => site.id), ...(sitesGone ?? [])]);
    const suggesting = new Set([
      ...(suggestions ?? []).map((route) => route.participantId),
      ...(suggestionsGone ?? []),
    ]);
    after = {
      ...after,
      ...(parties || partiesGone
        ? {
            parties: withParties(
              after.parties.filter((party) => !partiesGone?.includes(party.id)),
              parties ?? [],
            ),
          }
        : {}),
      ...(rules ? { rules } : {}),
      ...(times ? { times } : {}),
      ...(picture ? { picture: picture.imageId ? picture : null } : {}),
      ...(suggesting.size
        ? {
            suggestions: [
              ...(after.suggestions ?? []).filter((r) => !suggesting.has(r.participantId)),
              ...(suggestions ?? []),
            ],
          }
        : {}),
      ...(other.size
        ? { sites: [...after.sites.filter((site) => !other.has(site.id)), ...(sites ?? [])] }
        : {}),
    };
    Land.read.set(after, land); // the land is the same: not to be read anew
    return after;
  }

  /** The travel map with some of its hexes painted; the one given stays as it is. */
  static painted(travel: TravelMap, painted: TravelHexes): TravelMap {
    const before = Land.of(travel);
    const layer = (bytes: Uint8Array, values: string | undefined, width: number): Uint8Array => {
      if (!values) {
        return bytes;
      }
      const copy = bytes.slice();
      const given = bytesOf(values);
      painted.hexes.forEach((hex, i) => {
        copy.set(given.subarray(i * width, (i + 1) * width), hex * width);
      });
      return copy;
    };
    const land = new Land(
      layer(before.terrain, painted.terrain, 1),
      layer(before.vegetation, painted.vegetation, 1),
      layer(before.altitude, painted.altitude, 2),
      layer(before.lines, painted.lines, 1),
      layer(before.sideRoads, painted.sideRoads, SIDE_ROAD_BYTES),
      before.explored,
      before.paintedBits && painted.painted
        ? withBits(before.paintedBits, painted.hexes, bytesOf(painted.painted))
        : before.paintedBits,
    );
    const after: TravelMap = {
      ...travel,
      terrain: painted.terrain ? textOf(land.terrain) : travel.terrain,
      vegetation: painted.vegetation ? textOf(land.vegetation) : travel.vegetation,
      altitude: painted.altitude ? textOf(land.altitude) : travel.altitude,
      lines: painted.lines ? textOf(land.lines) : travel.lines,
      ...(painted.sideRoads ? { sideRoads: textOf(land.sideRoads) } : {}),
      ...(painted.painted && land.paintedBits ? { painted: textOf(land.paintedBits) } : {}),
    };
    Land.read.set(after, land);
    return after;
  }
}

/** Hexes with their values, as they are sent: only the {@code layers} given. */
export function hexesOf(
  values: ReadonlyMap<number, HexLand>,
  layers: readonly Layer[],
): TravelHexes {
  const all = [...values.values()];
  const single = (layer: Layer) => textOf(Uint8Array.from(all, (land) => land[layer]));
  return {
    hexes: [...values.keys()],
    ...(layers.includes('terrain') ? { terrain: single('terrain') } : {}),
    ...(layers.includes('vegetation') ? { vegetation: single('vegetation') } : {}),
    ...(layers.includes('altitude')
      ? {
          altitude: textOf(
            Uint8Array.from(
              all.flatMap(({ altitude }) => [(altitude >> 8) & 0xff, altitude & 0xff]),
            ),
          ),
        }
      : {}),
    ...(layers.includes('lines') ? { lines: single('lines') } : {}),
    ...(layers.includes('sideRoads')
      ? {
          sideRoads: textOf(
            Uint8Array.from(
              all.flatMap(({ sideRoads }) => [
                sideRoads & 0xff,
                (sideRoads >> 8) & 0xff,
                (sideRoads >> 16) & 0xff,
              ]),
            ),
          ),
        }
      : {}),
    ...(layers.includes('painted') ? { painted: single('painted') } : {}),
  };
}

/** The layers some painted hexes have values for. */
export function layersOf(painted: TravelHexes): Layer[] {
  return LAYERS.filter((layer) => !!painted[layer]);
}

/** What the hexes {@code painted} are now, in the same layers: painting that takes the painting back. */
export function unpainted(travel: TravelMap, painted: TravelHexes): TravelHexes {
  const land = Land.of(travel);
  return hexesOf(new Map(painted.hexes.map((hex) => [hex, land.at(hex)])), layersOf(painted));
}

function bitAt(bits: Uint8Array, index: number): number {
  return (bits[index >> 3] >> (index & 7)) & 1;
}

/** The bits with those of some hexes as given, a byte for each. */
function withBits(bits: Uint8Array, hexes: readonly number[], values: Uint8Array): Uint8Array {
  const after = bits.slice();
  hexes.forEach((hex, i) => {
    const bit = 1 << (hex & 7);
    after[hex >> 3] = values[i] ? after[hex >> 3] | bit : after[hex >> 3] & ~bit;
  });
  return after;
}

function altitudeAt(bytes: Uint8Array, index: number): number {
  return ((bytes[2 * index] << 24) | (bytes[2 * index + 1] << 16)) >> 16;
}

function bytesOf(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** Base64, a stretch at a time: a function takes only so many arguments. */
function textOf(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(text);
}
