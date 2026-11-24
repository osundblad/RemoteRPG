import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { boxOf, chairParts, drawChair, Part } from './chairs';
import { chairOf, FURNITURE } from './furniture';
import { furniturePiece } from '../../testing/furniture-piece';
import { Settings } from './object-generator';
import { SeatLayout, seatDecoration } from './seat-decoration';

const SEEDS = Array.from({ length: 12 }, (_, i) => i * 7919 + 1);
const LEVELS = Array.from({ length: 21 }, (_, i) => i / 20);
const layout = (more: Partial<SeatLayout> = {}): SeatLayout => ({
  u: 140,
  left: 0,
  right: 140,
  back: { left: 24, right: 116, rear: 7, front: 31 },
  arms: [
    { x: 8, w: 14, rear: 31, front: 118 },
    { x: 118, w: 14, rear: 31, front: 118 },
  ],
  finials: [
    { x: 14, y: 19, r: 11 },
    { x: 126, y: 19, r: 11 },
  ],
  middleTaken: false,
  sidesTaken: false,
  ...more,
});
const seat = (kind: 'highSeat' | 'throne', more: Settings = {}, seed = 3) =>
  chairOf(
    {
      ...FURNITURE.adjust!('chairType', { ...FURNITURE.defaults, ...furniturePiece(kind) }),
      wear: 0,
      ...more,
    },
    seed,
  );
const places = (parts: Part[]) =>
  parts.map((p) => boxOf(p.shape)).map((b) => [b.x + b.w / 2, b.y + b.h / 2]);

describe("a seat's decoration", () => {
  it('is none when plain, and more the kitschier, never fewer', () => {
    for (const seed of SEEDS) {
      expect(seatDecoration(layout(), 0, seed)).toEqual([]);
      let last = 0;
      for (const level of LEVELS) {
        const count = seatDecoration(layout(), level, seed).length;
        expect(count, `${level}`).toBeGreaterThanOrEqual(last);
        last = count;
      }
      expect(last).toBeGreaterThan(60);
    }
  });

  it('stays where it is as the level goes up, but for the studs, which close up', () => {
    for (const seed of SEEDS) {
      for (let i = 1; i < LEVELS.length; i++) {
        const large = (level: number) =>
          places(seatDecoration(layout(), level, seed).filter((p) => boxOf(p.shape).w > 5)).map(
            (p) => p.map((v) => v.toFixed(2)).join(),
          );
        const next = new Set(large(LEVELS[i]));
        expect(large(LEVELS[i - 1]).every((place) => next.has(place))).toBe(true);
      }
    }
  });

  it('is on the back and the rear half of the sides first', () => {
    for (const seed of SEEDS) {
      for (const level of LEVELS.filter((l) => l <= 0.7)) {
        for (const p of seatDecoration(layout(), level, seed)) {
          const y = boxOf(p.shape).y + boxOf(p.shape).h / 2;
          expect(y).toBeLessThan(31 + (118 - 31) * 0.55);
        }
      }
      const gaudy = seatDecoration(layout(), 1, seed);
      const rear = gaudy.filter((p) => boxOf(p.shape).y < 75).length;
      expect(rear).toBeGreaterThan(gaudy.length * 0.6);
    }
  });

  it('lies within the seat, each on its back or an arm, alike on both sides', () => {
    for (const seed of SEEDS) {
      for (const level of LEVELS) {
        const parts = seatDecoration(layout(), level, seed);
        for (const p of parts) {
          const box = boxOf(p.shape);
          expect(box.x).toBeGreaterThanOrEqual(-0.01);
          expect(box.x + box.w).toBeLessThanOrEqual(140.01);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(['back', 'arm0', 'arm1']).toContain(p.group);
        }
        const on = (group: string) => parts.filter((p) => p.group === group).length;
        expect(on('arm0')).toBe(on('arm1'));
      }
    }
  });

  it('is carved first, then gilded, then set with gems and pearls, and at the last with hearts', () => {
    const designs = (level: number) =>
      new Set(seatDecoration(layout(), level, 5).map((p) => p.ornament));
    const tints = (level: number) => new Set(seatDecoration(layout(), level, 5).map((p) => p.tint));
    expect(tints(0.25)).toEqual(new Set([undefined]));
    expect(designs(0.25)).toContain('scroll');
    expect(designs(0.25)).not.toContain('gem');
    expect(tints(0.35)).toContain('#d4ad45');
    expect(designs(0.5)).toContain('gem');
    expect(designs(0.5)).not.toContain('heart');
    expect(tints(0.5)).not.toContain('#f1ebe0');
    expect(tints(0.7)).toContain('#f1ebe0');
    expect(designs(1)).toContain('heart');
  });

  it('leaves the middle of the back and the rear of the arms to what is there already', () => {
    const at = (parts: Part[], x: number, y: number, r: number) =>
      parts.filter((p) => {
        const b = boxOf(p.shape);
        return Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y) < r;
      });
    for (const level of [0.2, 0.5, 1]) {
      const free = seatDecoration(layout(), level, 5);
      const taken = seatDecoration(layout({ middleTaken: true, sidesTaken: true }), level, 5);
      expect(at(free, 70, 19, 3)).toHaveLength(1);
      expect(at(taken, 70, 19, 3)).toHaveLength(0);
      expect(at(free, 15, 31 + 87 * 0.16, 2)).toHaveLength(1);
      expect(at(taken, 15, 31 + 87 * 0.16, 2)).toHaveLength(0);
    }
  });

  it.each(['highSeat', 'throne'] as const)('decorates a %s only as the slider says', (kind) => {
    const ornaments = (decoration: number) =>
      chairParts(seat(kind, { decoration })).filter((p) => p.role === 'ornament').length;
    expect(ornaments(0)).toBe(0);
    expect(ornaments(0.3)).toBeGreaterThan(5);
    expect(ornaments(1)).toBeGreaterThan(ornaments(0.5));
    // As it was before there was a slider, for a seat saved then.
    const { decoration, ...saved } = { ...FURNITURE.defaults };
    expect(decoration).toBe(0);
    expect(chairOf({ ...saved, ...furniturePiece(kind) }, 3).decoration).toBe(0);
  });

  it('draws every design, the same for the same seed, its gems dirtied by wear', () => {
    const calls = (more: Settings) => {
      const c = seat('highSeat', { decoration: 1, ...more });
      const recording = recordingContext(c.width, c.height);
      drawChair(recording.ctx, c);
      return recording.calls;
    };
    expect(calls({})).toEqual(calls({}));
    expect(calls({}).some((c) => c.name === 'bezierCurveTo')).toBe(true);
    const fills = (wear: number) =>
      calls({ wear })
        .filter((c) => c.name === 'set fillStyle')
        .map((c) => c.args[0]);
    expect(fills(0)).toContain('#f1ebe0');
    expect(fills(0.6)).not.toContain('#f1ebe0');
  });
});
