import { describe, expect, it } from 'vitest';
import {
  clockTime,
  dateValue,
  dayName,
  dayWord,
  happenedWhen,
  instantOf,
  isZone,
  lengthWords,
  sessionSpan,
  sessionWhen,
  suggestedStart,
  timeValue,
  wallOf,
  wallTime,
  zonePlace,
} from './session-times';

const STOCKHOLM = 'Europe/Stockholm';
const LONDON = 'Europe/London';
/** Sat 13 Dec 2026, 10:00 in Stockholm. */
const NOW = new Date('2026-12-13T09:00:00Z');

describe('session times', () => {
  describe('wall clocks', () => {
    it("reads a moment in a zone's clock, and back", () => {
      const wall = wallTime(new Date('2026-12-20T18:00:00Z'), STOCKHOLM);

      expect(wall).toEqual({ year: 2026, month: 12, day: 20, hour: 19, minute: 0 });
      expect(instantOf(wall, STOCKHOLM).toISOString()).toBe('2026-12-20T18:00:00.000Z');
      expect(instantOf(wall, LONDON).toISOString()).toBe('2026-12-20T19:00:00.000Z');
    });

    it('keeps the hour across summer time', () => {
      const summer = instantOf({ year: 2027, month: 6, day: 4, hour: 19, minute: 0 }, STOCKHOLM);

      expect(summer.toISOString()).toBe('2027-06-04T17:00:00.000Z');
    });

    it('moves a time summer time skips on by the gap, and takes the first of a time shown twice', () => {
      expect(
        instantOf({ year: 2027, month: 3, day: 28, hour: 2, minute: 30 }, STOCKHOLM).toISOString(),
      ).toBe('2027-03-28T01:30:00.000Z');
      expect(
        instantOf({ year: 2026, month: 10, day: 25, hour: 2, minute: 30 }, STOCKHOLM).toISOString(),
      ).toBe('2026-10-25T00:30:00.000Z');
    });

    it("writes and reads the date and time inputs' values", () => {
      const wall = { year: 2026, month: 1, day: 5, hour: 7, minute: 5 };

      expect(dateValue(wall)).toBe('2026-01-05');
      expect(timeValue(wall)).toBe('07:05');
      expect(wallOf('2026-01-05', '07:05')).toEqual(wall);
      expect(wallOf('', '07:05')).toBeNull();
      expect(wallOf('2026-01-05', '')).toBeNull();
    });

    it('knows zones and names their place', () => {
      expect(isZone(STOCKHOLM)).toBe(true);
      expect(isZone('Mars/Olympus')).toBe(false);
      expect(zonePlace(STOCKHOLM)).toBe('Stockholm');
      expect(zonePlace('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
      expect(zonePlace('UTC')).toBe('UTC');
    });
  });

  describe('words', () => {
    it('writes the time in the hour cycle asked for', () => {
      const at = new Date('2026-12-20T18:05:00Z');

      expect(clockTime(at, STOCKHOLM, false)).toBe('19:05');
      expect(clockTime(at, STOCKHOLM, true)).toBe('7:05 pm');
    });

    it('names the day, with its year when it is not this one', () => {
      expect(dayName(new Date('2026-12-20T18:00:00Z'), STOCKHOLM, NOW)).toBe('Sun 20 Dec');
      expect(dayName(new Date('2027-01-08T18:00:00Z'), STOCKHOLM, NOW)).toBe('Fri 8 Jan 2027');
    });

    it('says today and tomorrow in the viewer’s clock', () => {
      expect(dayWord(new Date('2026-12-13T18:00:00Z'), STOCKHOLM, NOW)).toBe('Today');
      expect(dayWord(new Date('2026-12-14T18:00:00Z'), STOCKHOLM, NOW)).toBe('Tomorrow');
      // Past midnight in Stockholm, still today in London.
      expect(dayWord(new Date('2026-12-13T23:30:00Z'), STOCKHOLM, NOW)).toBe('Tomorrow');
      expect(dayWord(new Date('2026-12-13T23:30:00Z'), LONDON, NOW)).toBe('Today');
    });

    it('says when something happened', () => {
      expect(happenedWhen(new Date('2026-12-13T08:20:00Z'), NOW, STOCKHOLM, false)).toBe(
        'today at 09:20',
      );
      expect(happenedWhen(new Date('2026-12-12T13:20:00Z'), NOW, STOCKHOLM, false)).toBe(
        'yesterday at 14:20',
      );
      expect(happenedWhen(new Date('2026-12-10T13:20:00Z'), NOW, STOCKHOLM, true)).toBe(
        'on Thu 10 Dec at 2:20 pm',
      );
    });

    it('writes lengths', () => {
      expect(lengthWords(30)).toBe('30 minutes');
      expect(lengthWords(60)).toBe('1 hour');
      expect(lengthWords(90)).toBe('1½ hours');
      expect(lengthWords(180)).toBe('3 hours');
      expect(lengthWords(200)).toBe('3 hours 20 min');
    });
  });

  describe('when a session is', () => {
    const friday = { startsAt: '2026-12-18T18:00:00Z', minutes: 180 };

    it('is in the viewer’s clock', () => {
      expect(sessionWhen(friday, NOW, STOCKHOLM, STOCKHOLM, false)).toBe('Fri 18 Dec, 19:00');
      expect(sessionWhen(friday, NOW, STOCKHOLM, null, false)).toBe('Fri 18 Dec, 19:00');
    });

    it("has the campaign's clock beside it when that shows another time", () => {
      expect(sessionWhen(friday, NOW, LONDON, STOCKHOLM, false)).toBe(
        'Fri 18 Dec, 18:00 your time (19:00 Stockholm)',
      );
      expect(sessionWhen(friday, NOW, 'America/New_York', STOCKHOLM, true)).toBe(
        'Fri 18 Dec, 1:00 pm your time (7:00 pm Stockholm)',
      );
      // Another zone with the same clock says nothing more.
      expect(sessionWhen(friday, NOW, 'Europe/Oslo', STOCKHOLM, false)).toBe('Fri 18 Dec, 19:00');
    });

    it("names the campaign's day too when that differs", () => {
      const late = { startsAt: '2026-12-18T23:30:00Z', minutes: 120 };

      expect(sessionWhen(late, NOW, LONDON, STOCKHOLM, false)).toBe(
        'Fri 18 Dec, 23:30 your time (Sat 19 Dec, 00:30 Stockholm)',
      );
    });

    it('says when it ends while it is on', () => {
      const now = new Date('2026-12-18T19:00:00Z');

      expect(sessionWhen(friday, now, STOCKHOLM, STOCKHOLM, false)).toBe('On now, until 22:00');
    });

    it('spans its hours, into the next day', () => {
      expect(sessionSpan(friday, STOCKHOLM, NOW, false)).toBe('Fri 18 Dec, 19:00–22:00');
      expect(
        sessionSpan({ startsAt: '2026-12-18T21:00:00Z', minutes: 240 }, STOCKHOLM, NOW, false),
      ).toBe('Fri 18 Dec, 22:00–02:00 next day');
      expect(
        sessionSpan({ startsAt: '2026-12-18T21:00:00Z', minutes: 720 * 3 }, STOCKHOLM, NOW, false),
      ).toBe('Fri 18 Dec, 22:00–10:00 Sun 20 Dec');
    });
  });

  describe('the next session suggested', () => {
    it('is a week after the last one', () => {
      expect(suggestedStart(['2026-12-11T18:00:00Z'], STOCKHOLM, NOW).toISOString()).toBe(
        '2026-12-18T18:00:00.000Z',
      );
    });

    it('is the last gap on, between a day and four weeks', () => {
      const fortnightly = ['2026-12-11T18:00:00Z', '2026-11-27T18:00:00Z'];
      const twoMonths = ['2026-12-11T18:00:00Z', '2026-10-09T17:00:00Z'];

      expect(suggestedStart(fortnightly, STOCKHOLM, NOW).toISOString()).toBe(
        '2026-12-25T18:00:00.000Z',
      );
      expect(suggestedStart(twoMonths, STOCKHOLM, NOW).toISOString()).toBe(
        '2026-12-18T18:00:00.000Z',
      );
    });

    it('is ahead, steps on from an old one', () => {
      expect(suggestedStart(['2026-11-06T18:00:00Z'], STOCKHOLM, NOW).toISOString()).toBe(
        '2026-12-18T18:00:00.000Z',
      );
    });

    it('stays at the hour across summer time', () => {
      const now = new Date('2027-03-25T09:00:00Z');

      expect(suggestedStart(['2027-03-26T18:00:00Z'], STOCKHOLM, now).toISOString()).toBe(
        '2027-04-02T17:00:00.000Z',
      );
    });

    it('is a week from today at seven in the evening with none before', () => {
      expect(suggestedStart([], STOCKHOLM, NOW).toISOString()).toBe('2026-12-20T18:00:00.000Z');
    });
  });
});
