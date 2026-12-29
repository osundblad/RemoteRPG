import { describe, expect, it } from 'vitest';
import { TRAVEL_TIMES, travelMap } from '../../testing/travel-map';
import { DAY, HOUR } from '../core/game-time';
import type { TravelTimes, TravelWay } from '../core/models';
import { hexesOf, Land } from './land';
import { LandGrid } from './land-grid';
import { HILLS, LAKE, MOUNTAINS, PLAIN, SEA } from './land-kinds';
import { hoursText, nightFalls, totalMinutes, TravelLand, untilNightfall } from './travel-time';
import cases from './travel-time.cases.json';

interface Case {
  case: string;
  terrain: number[];
  vegetation?: number[];
  road?: number[];
  sideRoads?: number[];
  river?: number[];
  times?: Partial<TravelTimes>;
  way: string;
  from: number;
  to: number;
  minutes: number | null;
}

/** A land {@code columns} wide of the terrains given, with roads between the pairs of hexes given. */
function land(
  terrain: readonly number[],
  {
    columns = terrain.length,
    vegetation = [],
    roads = [],
    rivers = [],
    sideRoads = [],
    times = {},
  }: LandOptions = {},
) {
  const rows = terrain.length / columns;
  const grid = new LandGrid('HEX_POINTY', columns, rows);
  const lines = terrain.map(() => 0);
  roads.forEach(([a, b]) => {
    const road = grid.between(a, b, 'road')!;
    lines[road.index] |= road.bit;
  });
  rivers.forEach(([a, b]) => {
    const river = grid.between(a, b, 'river')!;
    lines[river.index] |= river.bit;
  });
  const values = new Map(
    terrain.map((code, hex) => [
      hex,
      {
        terrain: code,
        vegetation: vegetation[hex] ?? 0,
        altitude: 0,
        lines: lines[hex],
        sideRoads: sideRoads[hex] ?? 0,
        painted: 1,
      },
    ]),
  );
  const { terrain: t, vegetation: v } = TRAVEL_TIMES;
  const travel = {
    ...travelMap(),
    ...{ columns, rows },
    ...(hexesOf(values, ['terrain', 'vegetation', 'altitude', 'lines', 'sideRoads']) as Required<
      ReturnType<typeof hexesOf>
    >),
    explored: btoa('\xff'.repeat(Math.ceil(terrain.length / 8))),
    rules: undefined,
    times: {
      ...{ ...TRAVEL_TIMES, ...times },
      terrain: { ...t, ...times.terrain },
      vegetation: { ...v, ...times.vegetation },
    },
  };
  return new TravelLand(travel, grid);
}

interface LandOptions {
  columns?: number;
  vegetation?: number[];
  roads?: [number, number][];
  rivers?: [number, number][];
  sideRoads?: number[];
  times?: Partial<TravelTimes>;
}

describe('a hex takes its time, as on the server', () => {
  it.each(cases as Case[])('$case', (c) => {
    const here = land(c.terrain, {
      vegetation: c.vegetation,
      roads: c.road ? [c.road as [number, number]] : [],
      rivers: c.river ? [c.river as [number, number]] : [],
      sideRoads: c.sideRoads,
      times: c.times,
    });
    expect(here.step(c.way as TravelWay, c.from, c.to)).toBe(c.minutes);
  });
});

describe('the quickest route', () => {
  /** 0 1 2 3 and, half a hex further on, 4 5 6 7. */
  const columns = 4;

  it('goes around what takes long, and not through water', () => {
    const p = PLAIN;
    const m = MOUNTAINS;
    const route = land([p, m, p, p, p, p, p, p], { columns }).quickest('FOOT', 0, 2)!;
    expect(route.hexes).toEqual([4, 5, 2]);
    expect(totalMinutes(route)).toBe(360);
    expect(land([p, LAKE, p, p, m, m, p, p], { columns }).quickest('FOOT', 0, 2)!.hexes).toEqual([
      4, 5, 2,
    ]);
    expect(land([p, m, p], { roads: [[0, 1]] }).quickest('FOOT', 0, 2)!.minutes).toEqual([
      120, 120,
    ]);
  });

  it('is none to the hex itself, or where no way leads', () => {
    expect(land([PLAIN, SEA, PLAIN]).quickest('FOOT', 0, 2)).toBeNull();
    expect(land([PLAIN, PLAIN]).quickest('FOOT', 0, 0)).toBeNull();
    expect(land([PLAIN, PLAIN, PLAIN]).quickest('BOAT', 0, 2)).toBeNull();
  });

  it('sails from shore to shore, and does not cross land', () => {
    expect(land([PLAIN, SEA, LAKE, HILLS]).quickest('BOAT', 0, 3)!.minutes).toEqual([60, 60, 60]);
    expect(land([PLAIN, SEA, PLAIN, SEA]).quickest('BOAT', 0, 3)).toBeNull();
    expect(land([PLAIN, SEA, PLAIN, SEA]).along('BOAT', 0, [1, 2, 3])).toBeNull();
  });

  it('counts what the viewer does not know as plain, or as water by boat, and says that it guesses', () => {
    const here = land([PLAIN, 0, 0]);
    const route = here.quickest('FOOT', 0, 2)!;
    expect(route.minutes).toEqual([120, 120]);
    expect(here.guesses(route)).toBe(true);
    expect(here.quickest('BOAT', 0, 2)!.minutes).toEqual([60, 60]);
    const known = land([PLAIN, PLAIN]);
    expect(known.guesses(known.quickest('FOOT', 0, 1)!)).toBe(false);
  });

  it('is found quickly on the largest map', () => {
    const here = land(
      Array.from({ length: 10_000 }, (_, i) => (i % 7 ? PLAIN : HILLS)),
      { columns: 100 },
    );
    const began = performance.now();
    expect(here.quickest('FOOT', 0, 9_999)!.hexes.length).toBeGreaterThan(98);
    expect(performance.now() - began).toBeLessThan(1_000);
  });
});

describe('what is told of a route', () => {
  it('adds up the hexes that are alike', () => {
    const here = land([PLAIN, HILLS, PLAIN, HILLS, MOUNTAINS, 0], { roads: [[3, 4]] });
    const route = here.quickest('FOOT', 0, 5)!;
    expect(here.breakdown(route)).toEqual([
      { land: 'Hills', hexes: 2, minutes: 360 },
      { land: 'Plain', hexes: 1, minutes: 120 },
      { land: 'Road', hexes: 1, minutes: 120 },
      { land: 'Unexplored', hexes: 1, minutes: 120 },
    ]);
    expect(here.km(route)).toBe(50);
  });

  it('tells when night falls on the way, and how far the party comes before', () => {
    const route = land([PLAIN, PLAIN, PLAIN, PLAIN]).quickest('FOOT', 0, 3)!;
    const at = (hour: number) => 2 * DAY + hour * HOUR;
    expect(untilNightfall(route, at(12))).toBeNull(); // there at 18:00
    expect(nightFalls(route, at(12))).toBe(false);
    expect(untilNightfall(route, at(13))!.hexes).toEqual([1, 2]);
    expect(nightFalls(route, at(17))).toBe(true);
    expect(untilNightfall(route, at(17))).toBeNull(); // not one hex before it
    expect(nightFalls(route, at(20))).toBe(false); // it is night already
  });

  it('writes a while short', () => {
    expect([45, 60, 150, 0].map(hoursText)).toEqual(['45 min', '1 h', '2 h 30 min', '0 min']);
  });
});

it('keeps the times and the suggestions a change brings', () => {
  const suggestions = [{ participantId: 'p1', partyId: 'm1', hexes: [2], way: 'FOOT' as const }];
  const before = travelMap();
  const after = Land.changed(before, { times: TRAVEL_TIMES, suggestions });
  expect(after).toMatchObject({ times: TRAVEL_TIMES, suggestions, sites: before.sites });

  const other = { ...suggestions[0], participantId: 'p2' };
  const anew = { ...suggestions[0], hexes: [1] };
  const both = Land.changed(Land.changed(after, { suggestions: [other] }), { suggestions: [anew] });
  expect(both.suggestions).toEqual([other, anew]);
  expect(Land.changed(both, { suggestionsGone: ['p1'] }).suggestions).toEqual([other]);
});
