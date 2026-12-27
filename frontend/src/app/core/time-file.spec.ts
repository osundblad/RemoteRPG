import dragonbaneSettings from '../../../../systems/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import dndSettings from '../../../../systems/Dungeons & Dragons 5E/campaign settings.yaml' with {
  loader: 'text',
};
import runequestSettings from '../../../../systems/RuneQuest/campaign settings.yaml' with {
  loader: 'text',
};
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { campaignSettingsFromYaml, campaignSettingsToYaml } from './campaign-settings-yaml';
import { NO_TIME } from './game-time';
import { GameTime } from './models';
import { DEFAULT_TIME_LENGTHS, readTime, timeEntry } from './time-file';

const ICONS = ['stunned', 'prone'];

describe('the time in a settings file', () => {
  it('is left out while its lengths are the defaults, also when the campaign keeps the time', () => {
    expect(timeEntry(null)).toBeNull();
    expect(timeEntry(NO_TIME)).toBeNull();
    expect(timeEntry({ ...NO_TIME, kept: true, now: 100, playersSee: false })).toBeNull();
  });

  it('writes the lengths in words, and only them', () => {
    const time: GameTime = {
      ...NO_TIME,
      kept: true,
      now: 5000,
      roundSeconds: 6,
      turnMinutes: 15,
      restMinutes: { 'Short rest': 60, 'Long rest': 480 },
    };
    expect(timeEntry(time)).toEqual({
      round: '6 seconds',
      turn: '15 minutes',
      rests: { 'Short rest': '1 hour', 'Long rest': '8 hours' },
    });
  });

  it('reads back what it wrote', () => {
    const time: GameTime = {
      ...NO_TIME,
      roundSeconds: 12,
      turnMinutes: 90,
      restMinutes: { Rest: 375 },
    };
    const ignored: string[] = [];
    expect(readTime(parse(JSON.stringify(timeEntry(time))), ignored)).toEqual({
      roundSeconds: 12,
      turnMinutes: 90,
      restMinutes: { Rest: 375 },
    });
    expect(ignored).toEqual([]);
  });

  it('takes short words and bare numbers: seconds for the round, minutes for the rest', () => {
    const ignored: string[] = [];
    expect(readTime({ round: 6, turn: 10, rests: { Nap: '1 h', Sleep: 480 } }, ignored)).toEqual({
      roundSeconds: 6,
      turnMinutes: 10,
      restMinutes: { Nap: 60, Sleep: 480 },
    });
    expect(ignored).toEqual([]);
  });

  it('has the defaults without the key', () => {
    expect(readTime(undefined, [])).toEqual(DEFAULT_TIME_LENGTHS);
    expect(readTime(null, [])).toEqual(DEFAULT_TIME_LENGTHS);
  });

  it('leaves out what is no while or too long, and says what it was', () => {
    const ignored: string[] = [];
    expect(
      readTime(
        {
          round: '11 minutes',
          turn: '30 seconds',
          rests: { Nap: 'soon', Forever: '31 days', Ok: '1 hour' },
          season: 'winter',
        },
        ignored,
      ),
    ).toEqual({ roundSeconds: 10, turnMinutes: null, restMinutes: { Ok: 60 } });
    expect(ignored).toEqual([
      'time season',
      'time round 11 minutes',
      'time turn 30 seconds',
      'time rest Nap soon',
      'time rest Forever 31 days',
    ]);
    const notAMap: string[] = [];
    expect(readTime('6 seconds', notAMap)).toEqual(DEFAULT_TIME_LENGTHS);
    expect(notAMap).toEqual(['time']);
    const restsNotAMap: string[] = [];
    expect(readTime({ rests: ['Nap'] }, restsNotAMap).restMinutes).toEqual({});
    expect(restsNotAMap).toEqual(['time rests']);
  });

  it('leaves out a rest with a longer name than the server takes, and says so', () => {
    const ignored: string[] = [];
    const longest = 'x'.repeat(30);
    const rests = { [` ${longest} `]: '1 h', [longest + 'y']: '1 h', Nap: '15 min' };
    expect(readTime({ rests }, ignored).restMinutes).toEqual({ [longest]: 60, Nap: 15 });
    expect(ignored).toEqual([`time rest ${longest}... (at most 30 characters)`]);
  });

  it('leaves out the rests past the most the server takes, and says so', () => {
    const ignored: string[] = [];
    const rests = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`Rest ${i + 1}`, '1 h']),
    );
    expect(Object.keys(readTime({ rests }, ignored).restMinutes)).toHaveLength(20);
    expect(ignored).toEqual(['time rest Rest 21 (at most 20 rests)']);
  });

  it('goes through a whole settings file, after the distances', () => {
    const text = campaignSettingsToYaml(
      [],
      [],
      [],
      {
        enabled: false,
        totalHpUsed: false,
        hitLocationsUsed: false,
        locationsReduceTotal: false,
        tables: [],
      },
      false,
      'CHEVRON',
      [],
      [],
      null,
      null,
      [],
      null,
      undefined,
      { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE', cones: 'DEGREES_53' },
      [],
      [{ name: 'Long rest', heals: true }],
      { ...NO_TIME, roundSeconds: 6, restMinutes: { 'Long rest': 480 } },
    );
    expect(text).toContain('time:\n  round: 6 seconds\n  rests:');
    expect(text.indexOf('time:')).toBeGreaterThan(text.indexOf('distances:'));
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.time).toEqual({
      roundSeconds: 6,
      turnMinutes: null,
      restMinutes: { 'Long rest': 480 },
    });
  });

  it.each([
    [
      'Dungeons & Dragons 5E',
      dndSettings,
      { roundSeconds: 6, turnMinutes: null, restMinutes: { 'Short rest': 60, 'Long rest': 480 } },
    ],
    ['RuneQuest', runequestSettings, { roundSeconds: 12, turnMinutes: null, restMinutes: {} }],
    [
      'Drakar & Demoner',
      dragonbaneSettings,
      { roundSeconds: 10, turnMinutes: 15, restMinutes: { 'Kort vila': 15, 'Lång vila': 360 } },
    ],
  ])('is read from the bundled %s settings', (_, text, time) => {
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.time).toEqual(time);
    expect(read.ok && read.ignored.filter((i) => i.startsWith('time'))).toEqual([]);
  });

  it('names the rests of Drakar & Demoner it gives lengths to', () => {
    const read = campaignSettingsFromYaml(dragonbaneSettings, ICONS);
    expect(read.ok && read.rests).toEqual([
      { name: 'Kort vila', heals: false },
      { name: 'Lång vila', heals: true },
    ]);
  });
});
