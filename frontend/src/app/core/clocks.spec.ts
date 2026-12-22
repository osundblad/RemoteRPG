import { describe, expect, it } from 'vitest';
import { clockText, clockTitle, mayFillClock } from './clocks';
import { Clock } from './models';

const guards: Clock = {
  id: 'c1',
  name: 'Guards alerted',
  segments: 6,
  filled: 4,
  kind: 'DANGER',
  shown: true,
  pinned: true,
  playersFill: false,
};

describe('clocks', () => {
  it('read as their name and how much of them is filled', () => {
    expect(clockText(guards, 4)).toBe('Guards alerted 4/6');
    expect(clockText(guards, 0)).toBe('Guards alerted 0/6');
  });

  it('are titled with their kind and how much is filled', () => {
    expect(clockTitle(guards)).toBe('Danger · Guards alerted 4/6');
    expect(clockTitle({ ...guards, kind: 'PROGRESS', filled: 1 })).toBe(
      'Progress · Guards alerted 1/6',
    );
  });

  it('may be filled by the GM always, by a player only when shown and the GM lets them', () => {
    expect(mayFillClock({ ...guards, shown: false }, true)).toBe(true);
    expect(mayFillClock(guards, false)).toBe(false);
    expect(mayFillClock({ ...guards, playersFill: true }, false)).toBe(true);
    expect(mayFillClock({ ...guards, shown: false, playersFill: true }, false)).toBe(false);
  });
});
