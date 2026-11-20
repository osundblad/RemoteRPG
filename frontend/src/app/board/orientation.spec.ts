import { describe, expect, it } from 'vitest';
import { orientationFlipped } from './orientation';

describe('orientationFlipped', () => {
  const size = (windowWidth: number, windowHeight: number) => ({ windowWidth, windowHeight });

  it('sees a tablet turned from upright to landscape, and back', () => {
    expect(orientationFlipped(size(820, 1180), size(1180, 820))).toBe(true);
    expect(orientationFlipped(size(1180, 820), size(820, 1180))).toBe(true);
  });

  it('leaves a window that only grows or shrinks alone', () => {
    expect(orientationFlipped(size(1366, 820), size(1200, 800))).toBe(false);
    expect(orientationFlipped(size(390, 844), size(390, 700))).toBe(false);
  });
});
