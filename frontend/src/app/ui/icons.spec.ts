import { describe, expect, it } from 'vitest';
import { ICONS } from './icons';

describe('ICONS', () => {
  it('draws each eye meaning differently: hidden from players, vision off, the Blind state', () => {
    const drawn = (['eye-off', 'vision-off', 'state-blind'] as const).map((name) =>
      JSON.stringify(ICONS[name]),
    );
    expect(new Set(drawn).size).toBe(3);
  });

  it('draws the random tables apart from the dice', () => {
    expect(JSON.stringify(ICONS['random-tables'])).not.toBe(JSON.stringify(ICONS.dice));
  });

  it('has a close X, drawn apart from the trash can that deletes', () => {
    expect(ICONS.close.lines).toHaveLength(2);
    expect(JSON.stringify(ICONS.close)).not.toBe(JSON.stringify(ICONS.trash));
  });
});
