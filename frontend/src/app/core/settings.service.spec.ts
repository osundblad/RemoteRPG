import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_FADED_NAME_OPACITY,
  keyLabel,
  MAX_CUSTOM_DICE,
  MAX_PEN_WIDTH,
  SettingsService,
} from './settings.service';

describe('SettingsService custom dice', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('adds dice buttons trimmed and once each, and remembers them', () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.addCustomDie(' 3d6 ')).toBe(true);
    expect(settings.addCustomDie('3d6')).toBe(false);
    expect(settings.addCustomDie('   ')).toBe(false);
    expect(settings.addCustomDie('d20 d20')).toBe(true);
    expect(settings.customDice()).toEqual(['3d6', 'd20 d20']);
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).customDice).toEqual([
      '3d6',
      'd20 d20',
    ]);

    settings.removeCustomDie('3d6');
    expect(settings.customDice()).toEqual(['d20 d20']);
  });

  it(`keeps at most ${MAX_CUSTOM_DICE} buttons`, () => {
    const settings = TestBed.inject(SettingsService);
    for (let i = 1; i <= MAX_CUSTOM_DICE; i++) {
      expect(settings.addCustomDie(`${i}d6`)).toBe(true);
    }
    expect(settings.addCustomDie('d100')).toBe(false);
    expect(settings.customDice()).toHaveLength(MAX_CUSTOM_DICE);
  });

  it('refuses dice with emoji, which the server would not roll, but keeps those stored before', () => {
    localStorage.setItem(
      'rrpg.settings',
      JSON.stringify({ customDice: ["'\u{1F6E1}\u{FE0F}' d20"] }),
    );
    const settings = TestBed.inject(SettingsService);
    expect(settings.addCustomDie("'\u{2714}' d20")).toBe(false);
    expect(settings.addCustomDie('d6 \u{1F409}')).toBe(false);
    expect(settings.customDice()).toEqual(["'\u{1F6E1}\u{FE0F}' d20"]);
  });

  it('reads stored buttons, leaving out what is not usable', () => {
    localStorage.setItem(
      'rrpg.settings',
      JSON.stringify({ customDice: ['2d6', 7, ' 2d6 ', '', 'x'.repeat(201), 'd8'] }),
    );
    expect(TestBed.inject(SettingsService).customDice()).toEqual(['2d6', 'd8']);
  });
});

describe('SettingsService stored settings', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it.each(['null', '[]', '"draw"', '7', '{not json'])(
    'starts from the defaults when %s is stored',
    (stored) => {
      localStorage.setItem('rrpg.settings', stored);
      const settings = TestBed.inject(SettingsService);
      expect(settings.shortcuts()['draw']).toBe('d');
      expect(settings.customDice()).toEqual([]);
    },
  );

  it('leaves out stored shortcuts and colors that are not text', () => {
    localStorage.setItem(
      'rrpg.settings',
      JSON.stringify({
        shortcuts: { draw: 7, move: 'x', unknown: 'u' },
        paletteColors: [null, '#123456'],
      }),
    );
    const settings = TestBed.inject(SettingsService);
    expect(settings.shortcuts()['draw']).toBe('d');
    expect(settings.shortcuts()['move']).toBe('x');
    expect(settings.actionForKey()('x')).toBe('move');
    expect(Object.keys(settings.shortcuts())).not.toContain('unknown');
    expect(settings.paletteColors()[0]).toBe('#000000'); // the default
    expect(settings.paletteColors()[1]).toBe('#123456');
  });
});

describe('SettingsService ping on long click', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('is on until turned off, which is remembered', () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.pingOnHold()).toBe(true);
    settings.setPingOnHold(false);
    expect(settings.pingOnHold()).toBe(false);

    TestBed.resetTestingModule();
    const later = TestBed.inject(SettingsService);
    expect(later.pingOnHold()).toBe(false);
    later.setPingOnHold(true);
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).pingOnHold).toBe(true);
  });

  it.each([{}, { pingOnHold: 'no' }, { pingOnHold: null }])('is on when %o is stored', (stored) => {
    localStorage.setItem('rrpg.settings', JSON.stringify(stored));
    expect(TestBed.inject(SettingsService).pingOnHold()).toBe(true);
  });

  it('shows the picture tool at uploads only once they pick so, and remembers it', () => {
    localStorage.setItem('rrpg.settings', '{"pictureToolAtUploads":"yes"}');
    const settings = TestBed.inject(SettingsService);
    expect(settings.pictureToolAtUploads()).toBe(false);
    settings.setPictureToolAtUploads(true);
    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).pictureToolAtUploads()).toBe(true);
  });

  it("has walls stop the GM's drags only once they pick so, and remembers it", () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.wallsStopMyDrags()).toBe(false);
    settings.setWallsStopMyDrags(true);

    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).wallsStopMyDrags()).toBe(true);
  });

  it('shows no move distances until the user picks, and remembers the pick', () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.moveDistances()).toBe('NONE');
    settings.setMoveDistances('OWN');
    expect(settings.moveDistances()).toBe('OWN');

    TestBed.resetTestingModule();
    const later = TestBed.inject(SettingsService);
    expect(later.moveDistances()).toBe('OWN');
    later.setMoveDistances('ALL');
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).moveDistances).toBe('ALL');
  });

  it.each([{}, { moveDistances: 'SOME' }, { moveDistances: null }, { moveDistances: true }])(
    'shows no move distances when %o is stored',
    (stored) => {
      localStorage.setItem('rrpg.settings', JSON.stringify(stored));
      expect(TestBed.inject(SettingsService).moveDistances()).toBe('NONE');
    },
  );
});

describe('SettingsService partly covered PC/NPC names', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('show at 30% until the user chooses otherwise, which is remembered', () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.fadedNameOpacity()).toBe(DEFAULT_FADED_NAME_OPACITY);
    expect(DEFAULT_FADED_NAME_OPACITY).toBe(0.3);
    settings.setFadedNameOpacity(0.65);
    expect(settings.fadedNameOpacity()).toBe(0.65);
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).fadedNameOpacity).toBe(0.65);

    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).fadedNameOpacity()).toBe(0.65);
  });

  it.each([
    [0, 0],
    [1, 1],
    [-0.2, 0],
    [3, 1],
    [0.123, 0.12],
    [Number.NaN, DEFAULT_FADED_NAME_OPACITY],
  ])('keeps %s within 0 to 1, in hundredths: %s', (chosen, kept) => {
    const settings = TestBed.inject(SettingsService);
    settings.setFadedNameOpacity(chosen);
    expect(settings.fadedNameOpacity()).toBe(kept);
  });

  it.each([{}, { fadedNameOpacity: 'half' }, { fadedNameOpacity: null }, { fadedNameOpacity: 7 }])(
    'reads %o as stored, the default for what is no number',
    (stored) => {
      localStorage.setItem('rrpg.settings', JSON.stringify(stored));
      const expected = stored.fadedNameOpacity === 7 ? 1 : DEFAULT_FADED_NAME_OPACITY;
      expect(TestBed.inject(SettingsService).fadedNameOpacity()).toBe(expected);
    },
  );
});

describe('SettingsService eraser colors', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('are red and cyan until changed, each by itself, which is remembered', () => {
    const settings = TestBed.inject(SettingsService);
    expect(settings.eraseColors()).toEqual({ whole: '#ff4d4d', part: '#00e5ff' });
    settings.setEraseColor('part', '#ABCDEF');
    expect(settings.eraseColors()).toEqual({ whole: '#ff4d4d', part: '#abcdef' });

    TestBed.resetTestingModule();
    expect(TestBed.inject(SettingsService).eraseColors()).toEqual({
      whole: '#ff4d4d',
      part: '#abcdef',
    });
  });

  it.each([null, 'red', [], {}, { whole: 7, part: null }, { whole: 'red', part: '#12345680' }])(
    'are the defaults when %o is stored',
    (eraseColors) => {
      localStorage.setItem('rrpg.settings', JSON.stringify({ eraseColors }));
      expect(TestBed.inject(SettingsService).eraseColors()).toEqual({
        whole: '#ff4d4d',
        part: '#00e5ff',
      });
    },
  );

  it('keeps a stored color beside one that is not usable', () => {
    localStorage.setItem(
      'rrpg.settings',
      JSON.stringify({ eraseColors: { whole: '#ABCDEF', part: 'x' } }),
    );
    expect(TestBed.inject(SettingsService).eraseColors()).toEqual({
      whole: '#abcdef',
      part: '#00e5ff',
    });
  });
});

describe('SettingsService maximum pencil width', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('is at most as wide as the server takes a stroke, also when stored wider', () => {
    localStorage.setItem('rrpg.settings', JSON.stringify({ maxPenWidth: 50_000 }));
    const settings = TestBed.inject(SettingsService);
    expect(settings.maxPenWidth()).toBe(MAX_PEN_WIDTH);
    settings.setMaxPenWidth(1e9);
    expect(settings.maxPenWidth()).toBe(MAX_PEN_WIDTH);
    settings.setMaxPenWidth(0);
    expect(settings.maxPenWidth()).toBe(1);
  });
});

describe('keyLabel', () => {
  it('names the space bar and shows other keys in capitals', () => {
    expect(keyLabel(' ')).toBe('Space');
    expect(keyLabel('w')).toBe('W');
    expect(keyLabel('')).toBe('Unset');
    expect(keyLabel('pageup')).toBe('Page Up');
    expect(keyLabel('pagedown')).toBe('Page Down');
  });
});
