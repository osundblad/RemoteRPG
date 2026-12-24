import {
  dayOrToday,
  isToday,
  logDividers,
  rolledWhen,
  secondsTime,
  startedWhen,
} from './log-times';

const ZONE = 'Europe/Stockholm';
/** Sunday 20 December 2026, 21:00 in Stockholm. */
const NOW = new Date('2026-12-20T20:00:00Z');

describe('log times', () => {
  it('knows what is today on the zone’s clock', () => {
    expect(isToday(new Date('2026-12-19T23:30:00Z'), NOW, ZONE)).toBe(true); // 00:30 the 20th
    expect(isToday(new Date('2026-12-19T22:30:00Z'), NOW, ZONE)).toBe(false);
  });

  it('dates a start by Today or its day, on a 24-hour clock', () => {
    expect(startedWhen(new Date('2026-12-20T18:02:00Z'), NOW, ZONE)).toBe('Today, 19:02');
    expect(startedWhen(new Date('2026-12-13T18:02:00Z'), NOW, ZONE)).toBe('Sun 13 Dec, 19:02');
    expect(dayOrToday(new Date('2025-12-13T18:02:00Z'), NOW, ZONE)).toBe('Sat 13 Dec 2025');
  });

  it('makes the formatter of a roll’s seconds once, however many rolls there are', () => {
    const made = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      expect(secondsTime(new Date('2026-12-20T06:05:09Z'), 'Pacific/Tongatapu')).toBe('19:05:09');
      const once = made.mock.calls.length;
      for (let roll = 0; roll < 200; roll++) {
        secondsTime(new Date(NOW.getTime() + roll * 1000), 'Pacific/Tongatapu');
      }

      expect(once).toBe(1);
      expect(made.mock.calls.length).toBe(once);
    } finally {
      made.mockRestore();
    }
  });

  it('gives a roll’s time to the second, with its day when not today', () => {
    expect(secondsTime(new Date('2026-12-20T06:05:09Z'), ZONE)).toBe('07:05:09');
    expect(rolledWhen(new Date('2026-12-20T18:02:31Z'), NOW, ZONE)).toBe('19:02:31');
    expect(rolledWhen(new Date('2026-12-19T18:02:31Z'), NOW, ZONE)).toBe('Sat 19 Dec, 19:02:31');
  });

  describe('logDividers', () => {
    const roll = (id: string, at: string) => ({ id, at });

    it('has none for a log of today with no long gap', () => {
      const rolls = [roll('a', '2026-12-20T16:00:00Z'), roll('b', '2026-12-20T19:59:00Z')];

      expect(logDividers(rolls, NOW, ZONE).size).toBe(0);
    });

    it('parts sessions after more than four hours, and dates a first roll that was not today', () => {
      const rolls = [
        roll('a', '2026-12-13T18:02:00Z'),
        roll('b', '2026-12-13T22:02:00Z'),
        roll('c', '2026-12-20T18:00:00Z'),
        roll('d', '2026-12-20T18:01:00Z'),
      ];

      expect([...logDividers(rolls, NOW, ZONE)]).toEqual([
        ['a', 'Sun 13 Dec, 19:02'],
        ['c', 'Today, 19:00'],
      ]);
    });

    it('never parts at midnight alone', () => {
      const rolls = [roll('a', '2026-12-19T22:50:00Z'), roll('b', '2026-12-19T23:10:00Z')];

      expect([...logDividers(rolls, NOW, ZONE)]).toEqual([['a', 'Sat 19 Dec, 23:50']]);
    });
  });
});
