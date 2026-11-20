import { afterEach, describe, expect, it, vi } from 'vitest';
import { PING_DURATION_MS, PING_RING_MS, pingLook, prefersReducedMotion } from './ping-look';

describe('pingLook', () => {
  it('sends rings out from the dot one after another, growing and fading as they go', () => {
    expect(pingLook(0, false).rings).toHaveLength(1);
    expect(pingLook(PING_RING_MS, false).rings).toHaveLength(3);

    const early = pingLook(100, false).rings[0];
    const later = pingLook(400, false).rings[0];
    expect(later.radius).toBeGreaterThan(early.radius);
    expect(later.alpha).toBeLessThan(early.alpha);
  });

  it('pulses the arrow and fades the whole ping out at the end', () => {
    expect(pingLook(0, false).pulse).not.toBe(pingLook(200, false).pulse);
    expect(pingLook(0, false).fade).toBe(1);
    expect(pingLook(PING_DURATION_MS - 350, false).fade).toBeCloseTo(0.5);
    expect(pingLook(PING_DURATION_MS + 50, false).fade).toBe(0);
  });

  it('stands still for a viewer who asked for less motion: one ring, the same all its life', () => {
    const looks = [0, 300, PING_RING_MS, PING_DURATION_MS - 1].map((age) => pingLook(age, true));
    expect(looks[0].rings).toHaveLength(1);
    expect(looks[0]).toMatchObject({ fade: 1, pulse: 1 });
    expect(looks[0].rings[0].alpha).toBe(1);
    looks.forEach((look) => expect(look).toEqual(looks[0]));
  });
});

describe('prefersReducedMotion', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows the system setting', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    }));
    expect(prefersReducedMotion()).toBe(true);

    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(prefersReducedMotion()).toBe(false);
  });

  it('moves where the browser cannot tell', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });
});
