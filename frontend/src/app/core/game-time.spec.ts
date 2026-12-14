import { describe, expect, it } from 'vitest';
import {
  burntOut,
  dayAndMinute,
  dayTimeText,
  DAY,
  durationText,
  HOUR,
  isNight,
  lightLeft,
  lightLeftText,
  lightLow,
  lightState,
  MINUTE,
  nextMorning,
  NO_TIME,
  parseDuration,
  passedText,
  restSeconds,
  timeOf,
  timeRunning,
} from './game-time';
import { GameTime, Light } from './models';

const LAMP: Light = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };
const TORCH: Light = { ...LAMP, burnsFor: HOUR };
const KEPT: GameTime = { ...NO_TIME, kept: true, now: 8 * HOUR };

describe('in-game time', () => {
  it('runs only while it is kept and has a value', () => {
    expect(timeRunning(KEPT)).toBe(true);
    expect(timeRunning({ ...KEPT, now: null })).toBe(false);
    expect(timeRunning({ ...KEPT, kept: false })).toBe(false);
    expect(timeRunning(null)).toBe(false);
    expect(timeRunning(undefined)).toBe(false);
  });

  it.each([
    [0, 'Day 1 · 00:00'],
    [8 * HOUR + 10 * MINUTE, 'Day 1 · 08:10'],
    [DAY - 1, 'Day 1 · 23:59'],
    [2 * DAY + 14 * HOUR + 20 * MINUTE, 'Day 3 · 14:20'],
  ])('tells %i seconds as %s', (seconds, text) => {
    expect(dayTimeText(seconds)).toBe(text);
  });

  it('splits a time into its day and minute of the day, and back', () => {
    const at = timeOf(3, 14 * 60 + 20);
    expect(at).toBe(2 * DAY + 14 * HOUR + 20 * MINUTE);
    expect(dayAndMinute(at)).toEqual({ day: 3, minute: 860 });
  });

  it('is night from 18:00 to 06:00', () => {
    expect(isNight(5 * HOUR + 59 * MINUTE)).toBe(true);
    expect(isNight(6 * HOUR)).toBe(false);
    expect(isNight(DAY + 17 * HOUR + 59 * MINUTE)).toBe(false);
    expect(isNight(DAY + 18 * HOUR)).toBe(true);
  });

  it("goes on to the same day's 06:00 before dawn, else the next day's", () => {
    expect(nextMorning(2 * HOUR)).toBe(6 * HOUR);
    expect(nextMorning(6 * HOUR)).toBe(DAY + 6 * HOUR);
    expect(nextMorning(22 * HOUR)).toBe(DAY + 6 * HOUR);
  });

  it.each([
    [6, '6 seconds'],
    [MINUTE, '1 minute'],
    [90 * MINUTE, '1 hour 30 minutes'],
    [8 * HOUR, '8 hours'],
    [DAY + HOUR, '1 day 1 hour'],
    [HOUR + 5, '1 hour'],
    [-15 * MINUTE, '-15 minutes'],
    [0, '0 minutes'],
  ])('words %i seconds as %s', (seconds, text) => {
    expect(durationText(seconds)).toBe(text);
  });

  it('tells the players how much time passed and what it is now', () => {
    expect(passedText(8 * HOUR, DAY + 6 * HOUR)).toBe('8 hours pass. It is now Day 2 · 06:00.');
    expect(passedText(HOUR, 9 * HOUR)).toBe('1 hour passes. It is now Day 1 · 09:00.');
    expect(passedText(HOUR + 30 * MINUTE, 9 * HOUR)).toBe(
      '1 hour 30 minutes pass. It is now Day 1 · 09:00.',
    );
  });

  describe('a while typed', () => {
    it.each([
      ['2h 30m', 2 * HOUR + 30 * MINUTE],
      ['2h30m', 2 * HOUR + 30 * MINUTE],
      ['1h30', HOUR + 30 * MINUTE],
      ['1d 6', DAY + 6 * HOUR],
      ['-15m', -15 * MINUTE],
      ['+1 hour', HOUR],
      ['45', 45 * MINUTE],
      ['1 day', DAY],
      ['8 hours', 8 * HOUR],
      ['1 hour 30 minutes', 90 * MINUTE],
      ['6 seconds', 6],
      ['1.5h', 90 * MINUTE],
      [' 10 MIN ', 10 * MINUTE],
    ])('reads %s', (text, seconds) => {
      expect(parseDuration(text)).toBe(seconds);
    });

    it.each(['', '-', 'soon', '2 weeks', '30 5', 'h'])('takes %j for no while', (text) => {
      expect(parseDuration(text)).toBeNull();
    });
  });

  it("finds a rest's length by its name in any case, while the time is kept", () => {
    const time = { ...KEPT, restMinutes: { 'Long rest': 480 } };
    expect(restSeconds(time, ' long REST ')).toBe(8 * HOUR);
    expect(restSeconds(time, 'Nap')).toBe(0);
    expect(restSeconds({ ...time, kept: false }, 'Long rest')).toBe(0);
    expect(restSeconds(null, 'Long rest')).toBe(0);
  });

  describe('a light that burns down', () => {
    it('has what is left of its time: lit, until it goes out; put out, as it was left', () => {
      expect(lightLeft({ ...TORCH, outAt: 1000 }, 400)).toBe(600);
      expect(lightLeft({ ...TORCH, outAt: 1000 }, 1200)).toBe(0);
      expect(lightLeft({ ...TORCH, lit: false, left: 300 }, 0)).toBe(300);
      expect(lightLeft({ ...TORCH, lit: false }, 0)).toBe(HOUR);
      expect(lightLeft(LAMP, 0)).toBeNull();
      expect(lightLeft(TORCH, 0)).toBeNull();
      expect(lightLeft({ ...TORCH, outAt: 1000 }, null)).toBeNull();
      expect(lightLeft(null, 0)).toBeNull();
    });

    it('is burnt out when it is not lit and has nothing left', () => {
      expect(burntOut({ ...TORCH, lit: false, left: 0 })).toBe(true);
      expect(burntOut({ ...TORCH, lit: false, left: 30 })).toBe(false);
      expect(burntOut({ ...TORCH, left: 0 })).toBe(false);
      expect(burntOut({ ...LAMP, lit: false, left: 0 })).toBe(false);
      expect(burntOut(null)).toBe(false);
    });

    it.each([
      [0, 'burnt out'],
      [30, '1 min left'],
      [40 * MINUTE, '40 min left'],
      [2 * HOUR, '2 h left'],
      [2 * HOUR + 10 * MINUTE, '2 h 10 min left'],
    ])('tells %i seconds left as %s', (seconds, text) => {
      expect(lightLeftText(seconds)).toBe(text);
    });

    it('says what it has left on its card, while the time is kept', () => {
      expect(lightState({ ...TORCH, outAt: 1000 + 40 * MINUTE }, 1000)).toBe('40 min left');
      expect(lightState({ ...TORCH, lit: false, left: 10 * MINUTE }, 0)).toBe(
        'put out, 10 min left',
      );
      expect(lightState({ ...TORCH, lit: false, left: 0 }, 0)).toBe('burnt out');
      expect(lightState(LAMP, 0)).toBeNull();
      expect(lightState({ ...TORCH, outAt: 1000 }, null)).toBeNull();
      expect(lightState(TORCH, 0)).toBeNull();
    });

    it('is low in its last ten minutes while lit', () => {
      expect(lightLow({ ...TORCH, outAt: 1000 }, 1000 - 10 * MINUTE)).toBe(true);
      expect(lightLow({ ...TORCH, outAt: 1000 }, 1000 - 10 * MINUTE - 1)).toBe(false);
      expect(lightLow({ ...TORCH, outAt: 1000 }, 1000)).toBe(false);
      expect(lightLow({ ...TORCH, lit: false, left: 60 }, 0)).toBe(false);
      expect(lightLow({ ...TORCH, outAt: 1000 }, null)).toBe(false);
      expect(lightLow(LAMP, 0)).toBe(false);
    });
  });
});
