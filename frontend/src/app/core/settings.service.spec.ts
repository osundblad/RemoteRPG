import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyLabel, MAX_CUSTOM_DICE, SettingsService } from './settings.service';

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

  it('reads stored buttons, leaving out what is not usable', () => {
    localStorage.setItem(
      'rrpg.settings',
      JSON.stringify({ customDice: ['2d6', 7, ' 2d6 ', '', 'x'.repeat(201), 'd8'] }),
    );
    expect(TestBed.inject(SettingsService).customDice()).toEqual(['2d6', 'd8']);
  });
});

describe('keyLabel', () => {
  it('names the space bar and shows other keys in capitals', () => {
    expect(keyLabel(' ')).toBe('Space');
    expect(keyLabel('w')).toBe('W');
    expect(keyLabel('')).toBe('Unset');
  });
});
