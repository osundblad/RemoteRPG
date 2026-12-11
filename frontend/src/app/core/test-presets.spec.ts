import { describe, expect, it } from 'vitest';
import { DEFAULT_TESTS } from './models';
import { sameTestRules, TEST_PRESETS, testPresetOf } from './test-presets';

describe('test presets', () => {
  it.each(TEST_PRESETS.map((p) => [p.name, p] as const))('recognises %s', (_name, preset) => {
    expect(testPresetOf(structuredClone(preset.rules))).toBe(preset);
  });

  it('has a different id and different rules for each game', () => {
    expect(new Set(TEST_PRESETS.map((p) => p.id)).size).toBe(TEST_PRESETS.length);
    TEST_PRESETS.forEach((a, i) =>
      TEST_PRESETS.slice(i + 1).forEach((b) => expect(sameTestRules(a.rules, b.rules)).toBe(false)),
    );
  });

  it('recognises the defaults, and rules changed in any way as none of them', () => {
    expect(testPresetOf(DEFAULT_TESTS)?.id).toBe('d100');
    const dod = TEST_PRESETS.find((p) => p.id === 'dod1987')!.rules;

    expect(testPresetOf({ ...dod, skillRoll: ' 1T20 ' })?.id).toBe('dod1987');
    expect(testPresetOf({ ...dod, statTarget: '$value * 2' })).toBeNull();
    expect(testPresetOf({ ...dod, compare: 'AT_LEAST' })).toBeNull();
    expect(testPresetOf({ ...dod, levels: [...dod.levels].reverse() })).toBeNull();
    expect(
      testPresetOf({ ...dod, levels: dod.levels.map((l) => ({ ...l, success: null })) }),
    ).toBeNull();
  });

  it("tells rules apart by their difficulties and their levels' confirmations", () => {
    const expert = TEST_PRESETS.find((p) => p.id === 'dod1985')!.rules;
    const first = expert.levels[0];

    expect(testPresetOf({ ...expert, difficulties: expert.difficulties.slice(1) })).toBeNull();
    expect(
      testPresetOf({
        ...expert,
        difficulties: expert.difficulties.map((d) => ({ ...d, first: null })),
      }),
    ).toBeNull();
    expect(
      testPresetOf({
        ...expert,
        levels: [{ ...first, confirmedBy: 'FAILURE' }, ...expert.levels.slice(1)],
      }),
    ).toBeNull();
    expect(
      testPresetOf({ ...expert, levels: [{ ...first, confirm: null }, ...expert.levels.slice(1)] }),
    ).toBeNull();
    // A level without a confirmation is the same whatever it says confirms it.
    const plain = expert.levels[1];
    expect(
      testPresetOf({
        ...expert,
        levels: [first, { ...plain, confirmedBy: 'FAILURE' }, ...expert.levels.slice(2)],
      }),
    ).toBe(TEST_PRESETS.find((p) => p.id === 'dod1985'));
  });
});
