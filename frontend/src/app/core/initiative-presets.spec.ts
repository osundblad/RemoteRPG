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

  it('deal cards in the games that draw them: Dragonbane, the Year Zero Engine and Savage Worlds', () => {
    const preset = (id: string) => INITIATIVE_PRESETS.find((p) => p.id === id)!.rules;
    expect(preset('dragonbane')).toMatchObject({
      value: 'CARDS',
      deck: 'ONE_TO_TEN',
      when: 'EVERY_ROUND',
      shuffle: 'EVERY_ROUND',
      order: 'LOWEST_FIRST',
      swap: true,
      keepCard: true,
    });
    expect(preset('yze')).toMatchObject({
      value: 'CARDS',
      deck: 'ONE_TO_TEN',
      when: 'ONCE',
      shuffle: 'WHEN_OUT',
      order: 'LOWEST_FIRST',
      swap: true,
      keepCard: false,
    });
    expect(preset('savage-worlds')).toMatchObject({
      value: 'CARDS',
      deck: 'PLAYING_CARDS',
      when: 'EVERY_ROUND',
      shuffle: 'AFTER_JOKER',
      order: 'HIGHEST_FIRST',
      swap: false,
    });
    // the server refuses formulas reading what a campaign lacks, so the presets leave those to the notes
    for (const id of ['dragonbane', 'yze', 'savage-worlds']) {
      expect(preset(id)).toMatchObject({ cardsDrawn: '1', turns: '1', playersRoll: false });
    }
  });

  it('are known again from the rules they fill in, spaces and empty ties aside', () => {
    const dod = INITIATIVE_PRESETS.find((p) => p.id === 'dod1987')!;
    expect(presetOf(dod.rules)).toBe(dod);
    expect(presetOf({ ...dod.rules, formula: ' 1T10 + $SMI ', ties: [''] })).toBe(dod);
    expect(presetOf({ ...dod.rules, playersRoll: false })).toBeNull();
    expect(presetOf(DEFAULT_INITIATIVE)).toBeNull();
  });

  it('tell the card games apart by every card setting; an empty count is one', () => {
    const dragonbane = INITIATIVE_PRESETS.find((p) => p.id === 'dragonbane')!;
    expect(presetOf(dragonbane.rules)).toBe(dragonbane);
    expect(presetOf({ ...dragonbane.rules, cardsDrawn: ' ', turns: ' 1 ' })).toBe(dragonbane);
    expect(presetOf({ ...dragonbane.rules, turns: '$ferocity' })).toBeNull();
    expect(presetOf({ ...dragonbane.rules, cardsDrawn: '2' })).toBeNull();
    expect(presetOf({ ...dragonbane.rules, keepCard: false })).toBeNull();
    expect(presetOf({ ...dragonbane.rules, swap: false })).toBeNull();
    expect(presetOf({ ...dragonbane.rules, shuffle: 'WHEN_OUT' })).toBeNull();
    expect(presetOf({ ...dragonbane.rules, deck: 'PLAYING_CARDS' })).toBeNull();
  });
});
