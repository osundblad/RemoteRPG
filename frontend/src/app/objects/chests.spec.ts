import { describe, expect, it } from 'vitest';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import {
  Chest,
  CHEST_STATES,
  chestBox,
  chestSize,
  ChestState,
  Contents,
  CONTENTS,
  contentsOf,
  drawChest,
} from './chests';
import { woodPixels } from './wood-texture';
import { channels } from './object-generator';
import { wornWood } from './wood-pieces';

const STATES = Object.keys(CHEST_STATES) as ChestState[];
const ALL = Object.keys(CONTENTS) as Contents[];
const chest = (more: Partial<Chest> = {}): Chest => ({
  state: 'closed',
  width: 140,
  depth: 84,
  domed: true,
  wood: { color: '#a8743f', paint: null, wear: 0.2, seed: 3 },
  fittings: '#4b4d51',
  lock: true,
  contents: 'empty',
  seed: 3,
  ...more,
});
function draw(c: Chest) {
  const size = chestSize(c.state, c.width, c.depth);
  const recording = recordingContext(size.w, size.h);
  drawChest(recording.ctx, c);
  return { size, calls: recording.calls };
}

describe("a chest's wood", () => {
  const light = (color: string) => channels(color).reduce((a, b) => a + b, 0);
  const mean = (pixels: Uint8ClampedArray) => {
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    }
    return sum / (pixels.length / 4);
  };

  it.each([null, '#8d3a32'])('gets darker the more worn, never lighter (paint: %s)', (paint) => {
    const look = [0, 0.25, 0.5, 0.75, 1].map((wear) =>
      wornWood({ color: '#a8743f', paint, wear, seed: 3 }),
    );
    const drawn = look.map((wood) =>
      mean(woodPixels(80, 80, { ...wood, material: wood.color, stone: false, gilt: false }, 'x')),
    );
    for (let i = 1; i < look.length; i++) {
      expect(light(look[i].color)).toBeLessThan(light(look[i - 1].color));
      expect(drawn[i]).toBeLessThan(drawn[i - 1] * 0.97);
    }
    expect(look.every((wood) => (wood.paint === null) === (paint === null))).toBe(true);
    expect(look[0]).toMatchObject({ color: '#a8743f', paint });
  });

  it.each(STATES)('is drawn darker when worn: %s', (state) => {
    const fills = (wear: number) =>
      draw(chest({ state, wood: { color: '#a8743f', paint: null, wear, seed: 3 } }))
        .calls.filter((c) => c.name === 'set fillStyle')
        .map((c) => c.args[0]);
    expect(fills(0)).toContain('#a8743f');
    expect(fills(1)).not.toContain('#a8743f');
    expect(fills(1)).toContain(wornWood({ color: '#a8743f', paint: null, wear: 1, seed: 3 }).color);
  });
});

describe('a chest', () => {
  it.each(STATES)('%s: has its box within its picture, with room for the rest of it', (state) => {
    const c = chest({ state });
    const size = chestSize(state, c.width, c.depth);
    const box = chestBox(c);
    expect([box.w, box.h]).toEqual([140, 84]);
    expect(box.x).toBeGreaterThan(0);
    expect(box.x + box.w).toBeLessThan(size.w);
    expect(box.y).toBeGreaterThan(0);
    expect(box.y + box.h).toBeLessThan(size.h);
  });

  it('needs more room open, for its lid, and most broken', () => {
    const height = (state: ChestState) => chestSize(state, 1, 0.6).h;
    expect(height('open')).toBeGreaterThan(height('closed') * 1.3);
    expect(height('broken')).toBeGreaterThan(height('open'));
  });

  it.each(STATES)('%s: lies within its picture whatever its design, contents and size', (state) => {
    for (const contents of ALL) {
      for (const [width, depth] of [
        [140, 84],
        [420, 42],
        [56, 280],
      ]) {
        for (let seed = 0; seed < 25; seed++) {
          const { size, calls } = draw(chest({ state, contents, width, depth, seed }));
          const off = placedPoints(calls).filter(
            (p) => p.x < -1 || p.y < -1 || p.x > size.w + 1 || p.y > size.h + 1,
          );
          expect(off).toEqual([]);
        }
      }
    }
  });

  it('draws each state, and each lid, its own way', () => {
    const drawn = STATES.map((state) => draw(chest({ state })).calls);
    expect(drawn[0]).not.toEqual(drawn[1]);
    expect(drawn[1]).not.toEqual(drawn[2]);
    expect(draw(chest({ domed: false })).calls).not.toEqual(drawn[0]);
    expect(draw(chest({ lock: false })).calls.length).toBeLessThan(drawn[0].length);
    expect(draw(chest({ fittings: null })).calls.length).toBeLessThan(drawn[0].length);
  });

  it.each(['open', 'broken'] as const)('shows its contents %s, and not closed', (state) => {
    const drawn = ALL.map((contents) => JSON.stringify(draw(chest({ state, contents })).calls));
    expect(new Set(drawn).size).toBe(ALL.length);
    const closed = ALL.map((contents) => JSON.stringify(draw(chest({ contents })).calls));
    expect(new Set(closed).size).toBe(1);
  });

  it('holds what was chosen, or what comes with the design', () => {
    for (const contents of ALL) {
      expect(contentsOf(contents, 5)).toBe(contents);
    }
    const byChance = Array.from({ length: 60 }, (_, seed) => contentsOf('chance', seed * 7919));
    expect(new Set(byChance)).toEqual(new Set(ALL));
    expect(contentsOf('chance', 8)).toBe(contentsOf('chance', 8));
    expect(ALL).toContain(contentsOf('constructor', 8));
  });
});
