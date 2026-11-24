import { describe, expect, it } from 'vitest';
import { FIREWOODS, Log, LOG_LENGTH, pileLogs, STACK_MARGIN, stackLogs } from './firewood';

const S = 140;
const look = { wood: 'birch', split: 0.5 };
const stack = (messiness: number, rows = 1, seed = 4) =>
  stackLogs(
    2 * S,
    (rows * LOG_LENGTH * 1.02 + 2 * STACK_MARGIN) * S,
    rows,
    look,
    messiness,
    S,
    seed,
  );
const askew = (logs: Log[]) =>
  logs.reduce((sum, l) => sum + Math.abs(l.turn - Math.PI / 2), 0) / logs.length;

describe('a stack of firewood', () => {
  it('has its logs beside each other, parallel, less so the messier', () => {
    expect(askew(stack(0))).toBeLessThan(0.015);
    expect(askew(stack(1))).toBeGreaterThan(askew(stack(0)) * 3);
    expect(stack(0.3)).toEqual(stack(0.3));
    expect(stack(0.3, 1, 5)).not.toEqual(stack(0.3));
  });

  it('covers its length in two layers, the lower darker and first', () => {
    const logs = stack(0);
    const heights = logs.map((l) => l.height);
    expect(heights.slice(0, 5).every((h) => h < 0.2)).toBe(true);
    const top = logs.filter((l) => l.height > 0.5).sort((a, b) => a.x - b.x);
    expect(top[0].x).toBeLessThan(0.25 * S);
    expect(top.at(-1)!.x).toBeGreaterThan(1.7 * S);
    top.slice(1).forEach((l, i) => expect(l.x).toBeGreaterThan(top[i].x));
  });

  it('has as many rows as asked, each as deep as its logs are long', () => {
    const rowOf = (l: Log) => Math.floor((l.y - STACK_MARGIN * S) / (LOG_LENGTH * 1.02 * S));
    expect(new Set(stack(0, 3).map(rowOf))).toEqual(new Set([0, 1, 2]));
  });

  it('is split, round, or of several woods, as asked', () => {
    const of = (wood: string, split: number) => stackLogs(280, 93, 1, { wood, split }, 0, S, 1);
    expect(of('oak', 1).every((l) => l.split && l.wood === 'oak')).toBe(true);
    expect(of('oak', 0).some((l) => l.split)).toBe(false);
    expect(new Set(of('mixed', 0.5).map((l) => l.wood))).toEqual(new Set(Object.keys(FIREWOODS)));
  });
});

describe('a pile of firewood', () => {
  const size = 2 * S;
  const logs = Array.from({ length: 12 }, (_, seed) => pileLogs(size, look, S, seed)).flat();
  const out = (l: Log) => Math.hypot(l.x - size / 2, l.y - size / 2) / (size / 2);

  it('lies within its circle, the same for the same seed', () => {
    for (const l of logs) {
      expect(out(l) * (size / 2) + l.length / 2).toBeLessThanOrEqual(size / 2);
    }
    expect(pileLogs(size, look, S, 3)).toEqual(pileLogs(size, look, S, 3));
    expect(pileLogs(size, look, S, 3)).not.toEqual(pileLogs(size, look, S, 4));
  });

  it('lies every way', () => {
    const ways = new Set(logs.map((l) => Math.floor(((l.turn % Math.PI) / Math.PI) * 8)));
    expect(ways.size).toBe(8);
  });

  it('is denser and higher towards its middle, all round it', () => {
    const edge = Math.max(...logs.map(out));
    const inner = logs.filter((l) => out(l) < edge / 2);
    const outer = logs.filter((l) => out(l) >= edge / 2);
    // The inner half of the radius is a quarter of the area.
    expect(inner.length / outer.length).toBeGreaterThan(0.75);
    const mean = (of: Log[]) => of.reduce((sum, l) => sum + l.height, 0) / of.length;
    expect(mean(inner)).toBeGreaterThan(mean(outer) + 0.25);
    const quarter = (l: Log) => (l.x > size / 2 ? 1 : 0) + (l.y > size / 2 ? 2 : 0);
    for (const q of [0, 1, 2, 3]) {
      expect(logs.filter((l) => quarter(l) === q).length / logs.length).toBeCloseTo(0.25, 1);
    }
  });

  it('is laid from the bottom up', () => {
    const one = pileLogs(size, look, S, 5).map((l) => l.height);
    expect(one).toEqual([...one].sort((a, b) => a - b));
  });

  it('has more logs the larger it is', () => {
    expect(pileLogs(4 * S, look, S, 1).length).toBeGreaterThan(
      pileLogs(1.5 * S, look, S, 1).length * 4,
    );
  });
});
