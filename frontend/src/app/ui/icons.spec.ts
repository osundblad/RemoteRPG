import { describe, expect, it } from 'vitest';
import { ICONS } from './icons';

describe('ICONS', () => {
  it('draws each eye meaning differently: hidden from players, vision off, the Blind state', () => {
    const drawn = (['eye-off', 'vision-off', 'state-blind'] as const).map((name) =>
      JSON.stringify(ICONS[name]),
    );
    expect(new Set(drawn).size).toBe(3);
  });
});
