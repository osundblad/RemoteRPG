import { describe, expect, it } from 'vitest';
import { mathEngineChecksum } from './math-engine';

describe('mathEngineChecksum', () => {
  it('is eight hex digits, the same each time on one engine', () => {
    const checksum = mathEngineChecksum();
    expect(checksum).toMatch(/^[0-9a-f]{8}$/);
    expect(mathEngineChecksum()).toBe(checksum);
  });

  it('changes when a Math function gives another last bit', () => {
    const before = mathEngineChecksum();
    const pow = Math.pow;
    try {
      Math.pow = (x: number, y: number) => pow(x, y) * (1 + Number.EPSILON);
      expect(mathEngineChecksum()).not.toBe(before);
    } finally {
      Math.pow = pow;
    }
    expect(mathEngineChecksum()).toBe(before);
  });
});
