import { describe, expect, it } from 'vitest';
import { DEFAULT_INITIATIVE, INITIATIVE_PRESETS, presetOf } from './initiative-presets';
import { MAX_INITIATIVE_FORMULA, MAX_INITIATIVE_TIES } from './rules-limits';

describe('initiative presets', () => {
  it('each fill in every setting, within the limits the server keeps to', () => {
    const keys = Object.keys(DEFAULT_INITIATIVE).sort();
    for (const preset of INITIATIVE_PRESETS) {
      expect(Object.keys(preset.rules).sort(), preset.name).toEqual(keys);
      expect(preset.rules.formula.length, preset.name).toBeLessThanOrEqual(MAX_INITIATIVE_FORMULA);
      expect(preset.rules.ties.length, preset.name).toBeLessThanOrEqual(MAX_INITIATIVE_TIES);
    }
    expect(new Set(INITIATIVE_PRESETS.map((p) => p.id)).size).toBe(INITIATIVE_PRESETS.length);
  });

  it('are those of the games: D&D, Drakar och Demoner and RuneQuest as the bundled systems have them', () => {
    const preset = (id: string) => INITIATIVE_PRESETS.find((p) => p.id === id)!.rules;
    expect(preset('dnd5e')).toMatchObject({
      formula: 'd20 + floor(($DEX - 10) / 2)',
      order: 'HIGHEST_FIRST',
      ties: ['$DEX'],
    });
    expect(preset('dnd2024')).toMatchObject({
      surprise: 'OTHER_FORMULA',
      surprisedFormula: 'ndl(1, 2, 20) + floor(($DEX - 10) / 2)',
    });
    expect(preset('dod1987')).toMatchObject({
      formula: '1T10 + $SMI',
      when: 'EVERY_ROUND',
      lastTie: 'ROLL_AGAIN',
    });
    expect(preset('runequest')).toMatchObject({
      when: 'EVERY_ROUND',
      order: 'LOWEST_FIRST',
      ties: ['$AGI'],
      withoutSheet: '',
    });
  });

  it('are known again from the rules they fill in, spaces and empty ties aside', () => {
    const dod = INITIATIVE_PRESETS.find((p) => p.id === 'dod1987')!;
    expect(presetOf(dod.rules)).toBe(dod);
    expect(presetOf({ ...dod.rules, formula: ' 1T10 + $SMI ', ties: [''] })).toBe(dod);
    expect(presetOf({ ...dod.rules, playersRoll: false })).toBeNull();
    expect(presetOf(DEFAULT_INITIATIVE)).toBeNull();
  });
});
