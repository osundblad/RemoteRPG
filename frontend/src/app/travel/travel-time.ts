import type { TravelMap, TravelTimes, TravelWay } from '../core/models';
import { DAY, HOUR, isNight, MINUTE } from '../core/game-time';
import { landText } from './hex-facts';
import { Land } from './land';
import { LandGrid } from './land-grid';
import { isWater, TERRAINS, UNEXPLORED, VEGETATIONS } from './land-kinds';

/** A way over a travel map from one hex to another, and how long each hex of it takes. */
export interface Route {
  readonly way: TravelWay;
  readonly from: number;
  /** The hexes after the first, in order. */
  readonly hexes: readonly number[];
  /** How long each of them takes, in minutes. */
  readonly minutes: readonly number[];
}

/** When night falls, on the day's clock. */
const NIGHTFALL = 18 * HOUR;

/** The land of a travel map with how long it takes to travel, as far as the viewer knows it. */
export class TravelLand {
  private readonly land: Land;
  private readonly times: TravelTimes;

  constructor(
    private readonly travel: TravelMap,
    private readonly grid: LandGrid,
  ) {
    this.land = Land.of(travel);
    this.times = timesOf(travel);
  }

  /**
   * How long it takes from a hex to the one next to it, in minutes; null when that cannot be done that way. The
   * server's TravelTimes works out the same: {@code travel-time.cases.json} holds both to it. What a player does not
   * know counts as plain on foot and as water by boat.
   */
  step(way: TravelWay, from: number, to: number): number | null {
    const { times } = this;
    const { terrain, vegetation } = this.land.at(to);
    if (way === 'BOAT') {
      return this.sails(from) || this.sails(to) ? times.waterMinutes : null;
    }
    if (isWater(terrain)) {
      return null;
    }
    const road = this.grid.between(from, to, 'road');
    if (road && this.land.at(road.index).lines & road.bit) {
      return times.hexMinutes;
    }
    const ground = TERRAINS.find((t) => t.code === terrain)?.key;
    const growing = VEGETATIONS.find((v) => v.code === vegetation)?.key;
    const percents =
      ((ground && times.terrain[ground]) ?? 100) * ((growing && times.vegetation[growing]) ?? 100);
    return Math.floor((times.hexMinutes * percents + 5000) / 10_000);
  }

  /** The quickest route, the one of fewest hexes among those as quick; null for none, or for the hex itself. */
  quickest(way: TravelWay, from: number, to: number): Route | null {
    if (from === to) {
      return null;
    }
    // Dijkstra, with the hexes to look at kept in buckets by the time it takes to get there.
    const { size } = this.grid;
    const best = new Float64Array(size).fill(Infinity);
    const steps = new Uint32Array(size);
    const before = new Int32Array(size).fill(-1);
    const buckets = new Map<number, number[]>([[0, [from]]]);
    const times = new Heap();
    best[from] = 0;
    times.push(0);
    for (let time = times.pop(); time !== null; time = times.pop()) {
      const hexes = buckets.get(time)!;
      buckets.delete(time);
      for (const hex of hexes) {
        if (best[hex] !== time || !this.goesOn(way, hex, from)) {
          continue;
        }
        if (hex === to) {
          break;
        }
        for (const next of this.grid.around(hex, 1)) {
          const takes = next === hex ? null : this.step(way, hex, next);
          if (takes === null) {
            continue;
          }
          const there = time + takes;
          if (there < best[next] || (there === best[next] && steps[hex] + 1 < steps[next])) {
            best[next] = there;
            steps[next] = steps[hex] + 1;
            before[next] = hex;
            const bucket = buckets.get(there);
            if (bucket) {
              bucket.push(next);
            } else {
              buckets.set(there, [next]);
              times.push(there);
            }
          }
        }
      }
      if (best[to] <= time) {
        break;
      }
    }
    if (best[to] === Infinity) {
      return null;
    }
    const hexes: number[] = [];
    for (let hex = to; hex !== from; hex = before[hex]) {
      hexes.unshift(hex);
    }
    return this.along(way, from, hexes);
  }

  /** The route through just these hexes; null when it cannot be gone that way. */
  along(way: TravelWay, from: number, hexes: readonly number[]): Route | null {
    const minutes: number[] = [];
    let at = from;
    for (const next of hexes) {
      const takes = this.goesOn(way, at, from) ? this.step(way, at, next) : null;
      if (takes === null) {
        return null;
      }
      minutes.push(takes);
      at = next;
    }
    return minutes.length ? { way, from, hexes, minutes } : null;
  }

  /** What the hexes of a route are and take, those alike together: "Hills, broadleaf forest", 3 hexes, 270 minutes. */
  breakdown(route: Route): { land: string; hexes: number; minutes: number }[] {
    const parts = new Map<string, { land: string; hexes: number; minutes: number }>();
    let at = route.from;
    route.hexes.forEach((hex, i) => {
      const here = this.land.at(hex);
      const minutes = route.minutes[i];
      const road = route.way === 'FOOT' ? this.grid.between(at, hex, 'road') : null;
      const land =
        here.terrain === UNEXPLORED
          ? 'Unexplored'
          : road && this.land.at(road.index).lines & road.bit
            ? 'Road'
            : landText(here);
      const part = parts.get(land);
      parts.set(land, {
        land,
        hexes: (part?.hexes ?? 0) + 1,
        minutes: (part?.minutes ?? 0) + minutes,
      });
      at = hex;
    });
    return [...parts.values()];
  }

  /** Whether the viewer does not know all the hexes of the route. */
  guesses(route: Route): boolean {
    return route.hexes.some((hex) => this.land.at(hex).terrain === UNEXPLORED);
  }

  /** How far a route is, in kilometers. */
  km(route: Route): number {
    return route.hexes.length * this.times.hexKm;
  }

  /** Whether a route goes on from the hex: a boat that has come ashore does not. */
  private goesOn(way: TravelWay, hex: number, from: number): boolean {
    return way === 'FOOT' || hex === from || this.sails(hex);
  }

  /** Whether a boat may be there, as far as the viewer knows. */
  private sails(hex: number): boolean {
    const { terrain } = this.land.at(hex);
    return isWater(terrain) || terrain === UNEXPLORED;
  }
}

/** How long the hexes take on the map: in the GM's rules, or told to a player by itself. */
export function timesOf(travel: TravelMap): TravelTimes {
  return travel.rules?.times ?? travel.times ?? NO_TIMES;
}

/** Until the server says. */
const NO_TIMES: TravelTimes = {
  hexMinutes: 120,
  waterMinutes: 60,
  hexKm: 10,
  terrain: {},
  vegetation: {},
};

/** How long a route takes in all, in minutes. */
export function totalMinutes(route: Route): number {
  return route.minutes.reduce((sum, minutes) => sum + minutes, 0);
}

/** The first hexes of a route, as a route of their own. */
export function firstPart(route: Route, count: number): Route {
  return { ...route, hexes: route.hexes.slice(0, count), minutes: route.minutes.slice(0, count) };
}

/** When a route begun at {@code now} by day is still under way as night falls. */
export function nightFalls(route: Route, now: number): boolean {
  return !isNight(now) && now + totalMinutes(route) * MINUTE > nightfall(now);
}

/** The part of the route that is gone before night falls; null for none, or for all of it. */
export function untilNightfall(route: Route, now: number): Route | null {
  if (!nightFalls(route, now)) {
    return null;
  }
  let at = now;
  let count = 0;
  while (at + route.minutes[count] * MINUTE <= nightfall(now)) {
    at += route.minutes[count++] * MINUTE;
  }
  return count ? firstPart(route, count) : null;
}

function nightfall(now: number): number {
  return Math.floor(now / DAY) * DAY + NIGHTFALL;
}

/** A while as "2 h 30 min". */
export function hoursText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : '', rest || !hours ? `${rest} min` : ''].filter(Boolean).join(' ');
}

export function hexCount(hexes: number): string {
  return hexes === 1 ? '1 hex' : `${hexes} hexes`;
}

/** Numbers, the least first out. */
class Heap {
  private readonly items: number[] = [];

  push(value: number): void {
    const { items } = this;
    let at = items.push(value) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (items[parent] <= value) {
        break;
      }
      items[at] = items[parent];
      at = parent;
    }
    items[at] = value;
  }

  pop(): number | null {
    const { items } = this;
    if (!items.length) {
      return null;
    }
    const least = items[0];
    const last = items.pop()!;
    if (items.length) {
      let at = 0;
      for (;;) {
        let child = 2 * at + 1;
        if (child + 1 < items.length && items[child + 1] < items[child]) {
          child++;
        }
        if (child >= items.length || items[child] >= last) {
          break;
        }
        items[at] = items[child];
        at = child;
      }
      items[at] = last;
    }
    return least;
  }
}
