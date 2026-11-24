import { describe, expect, it } from 'vitest';
import {
  BARREL_GROUPS,
  BARREL_REACH,
  BarrelGroup,
  barrelLayout,
  barrelsSize,
  barrelStates,
  MAX_BARRELS,
} from './barrels';
import { random } from './noise';

const D = 100;
const GROUPS = Object.keys(BARREL_GROUPS) as BarrelGroup[];
const COUNTS = Array.from({ length: MAX_BARRELS }, (_, i) => i + 1);
const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 3);

describe('a group of barrels', () => {
  it.each(GROUPS)(
    '%s: has as many as asked, within its size, the same for the same seed',
    (group) => {
      for (const count of COUNTS) {
        const size = barrelsSize(group, count);
        for (const seed of SEEDS) {
          const barrels = barrelLayout(group, count, D, seed);
          expect(barrels).toHaveLength(count);
          expect(barrelLayout(group, count, D, seed)).toEqual(barrels);
          for (const b of barrels) {
            // A lying one among others lies upright, so it reaches less across.
            const reach = (group === 'side' && count > 1 ? 0.52 : BARREL_REACH[b.state]) * D;
            expect(b.x - reach).toBeGreaterThanOrEqual(0);
            expect(b.x + reach).toBeLessThanOrEqual(size.w * D);
            expect(b.y - reach).toBeGreaterThanOrEqual(0);
            expect(b.y + reach).toBeLessThanOrEqual(size.h * D);
          }
        }
      }
    },
  );

  it.each(['standing', 'broken', 'mixed'] as const)('%s: none lies over another', (group) => {
    for (const count of COUNTS) {
      for (const seed of SEEDS) {
        const barrels = barrelLayout(group, count, D, seed);
        barrels.forEach((a, i) =>
          barrels.slice(i + 1).forEach((b) => {
            const apart = Math.hypot(a.x - b.x, a.y - b.y);
            const room = (BARREL_REACH[a.state] + BARREL_REACH[b.state]) * D;
            // Their reaches are circles round them: a pixel or two of two circles is no barrel over another.
            expect(apart).toBeGreaterThan(room - 3);
          }),
        );
      }
    }
  });

  it('lies side by side much the same way when they lie together, any way when alone', () => {
    const upright = (turn: number) => Math.abs(Math.sin(turn));
    for (const seed of SEEDS) {
      for (const b of barrelLayout('side', 4, D, seed)) {
        expect(upright(b.turn)).toBeGreaterThan(0.98);
      }
    }
    const alone = SEEDS.map((seed) => upright(barrelLayout('side', 1, D, seed)[0].turn));
    expect(Math.min(...alone)).toBeLessThan(0.3);
    expect(Math.max(...alone)).toBeGreaterThan(0.9);
  });

  it('is alike unless mixed', () => {
    for (const group of ['standing', 'side', 'broken'] as const) {
      expect(new Set(barrelStates(group, 5, random(1)))).toEqual(new Set([group]));
    }
  });

  it('mixed, stands for the most part, with others fallen and one broken at most', () => {
    let broken = 0;
    for (const count of COUNTS.slice(1)) {
      for (const seed of SEEDS) {
        const states = barrelStates('mixed', count, random(seed));
        const standing = states.filter((s) => s === 'standing').length;
        expect(standing).toBeGreaterThanOrEqual(count / 2);
        expect(standing).toBeLessThan(count);
        expect(states.filter((s) => s === 'broken').length).toBeLessThanOrEqual(1);
        broken += states.includes('broken') ? 1 : 0;
      }
    }
    expect(broken).toBeGreaterThan(20);
  });
});
