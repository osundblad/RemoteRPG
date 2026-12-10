import { DEFAULT_TESTS, TestRules } from './models';

/** How a game rolls its tests; {@code note} says what to check in the campaign, when there is something. */
export interface TestPreset {
  id: string;
  name: string;
  rules: TestRules;
  note?: string;
}

/** The games' tests, each filling in every setting; the GM can change any of them afterwards. */
export const TEST_PRESETS: readonly TestPreset[] = [
  {
    id: 'd100',
    name: 'd100 under the value',
    rules: DEFAULT_TESTS,
    note: 'A skill rolls d100 under its value, a stat under five times its value; no levels.',
  },
  {
    id: 'runequest',
    name: 'RuneQuest / BRP',
    rules: {
      ...DEFAULT_TESTS,
      // 01-05 always succeeds and 96-00 always fails: the target is held between 5 and 95.
      skillTarget: 'clamp($value, 5, 95)',
      statTarget: 'clamp($value * 5, 5, 95)',
      levels: [
        { name: 'Critical', when: '$roll <= max(1, round($target / 20))', success: true },
        { name: 'Special', when: '$roll <= round($target / 5)', success: true },
        { name: 'Fumble', when: '$roll >= 100 - floor((100 - $target) / 20)', success: false },
      ],
    },
    note:
      'A stat rolls under five times its value. 01-05 always succeeds and 96-00 always fails, so a skill over 95 ' +
      'has the critical and special of 95.',
  },
  {
    id: 'coc7',
    name: 'Call of Cthulhu 7e',
    rules: {
      ...DEFAULT_TESTS,
      statTarget: '$value',
      levels: [
        { name: 'Critical', when: '$roll == 1', success: true },
        { name: 'Fumble', when: '$roll == 100 || ($target < 50 && $roll >= 96)', success: false },
        { name: 'Extreme', when: '$roll <= floor($target / 5)', success: true },
        { name: 'Hard', when: '$roll <= floor($target / 2)', success: true },
      ],
    },
    note: 'Characteristics are rolled under as they are (0-99). Bonus and penalty dice are rolled by hand.',
  },
  {
    id: 'dod1987',
    name: 'Drakar och Demoner 1987–94',
    rules: {
      ...DEFAULT_TESTS,
      skillRoll: '1T20',
      statRoll: '1T20',
      statTarget: '$value',
      levels: [
        { name: 'Perfekt', when: '$roll <= ceil($target / 10)', success: true },
        { name: 'Fummel', when: '$roll == 20', success: false },
      ],
    },
    note: 'Skills and stats are rolled under with 1T20; a stat test with a modifier is rolled by hand.',
  },
  {
    id: 'dragonbane',
    name: 'Dragonbane (Drakar och Demoner 2023)',
    rules: {
      ...DEFAULT_TESTS,
      skillRoll: 'd20',
      statRoll: 'd20',
      statTarget: '$value',
      levels: [
        { name: 'Dragon', when: '$roll == 1', success: true },
        { name: 'Demon', when: '$roll == 20', success: false },
      ],
    },
    note: 'A boon or bane (the better or worse of two d20) is rolled by hand.',
  },
  {
    id: 'dnd5e',
    name: 'D&D 5e',
    rules: {
      skillRoll: 'd20 + $value',
      skillTarget: '',
      statRoll: 'd20 + floor(($value - 10) / 2)',
      statTarget: '',
      compare: 'AT_LEAST',
      levels: [
        { name: 'Natural 20', when: '$dice == 20', success: null },
        { name: 'Natural 1', when: '$dice == 1', success: null },
      ],
    },
    note:
      'A skill is its whole bonus, as the sheets have it; a stat rolls its ability modifier. There is no target: ' +
      'the GM compares the total with the DC. Advantage is rolled by hand.',
  },
];

/** The preset the rules are, or null when they are none of them (custom). */
export function testPresetOf(rules: TestRules): TestPreset | null {
  return TEST_PRESETS.find((p) => sameTestRules(p.rules, rules)) ?? null;
}

/** Whether two sets of rules roll and judge alike: the same formulas (trimmed), comparison and levels in order. */
export function sameTestRules(a: TestRules, b: TestRules): boolean {
  const level = (l: TestRules['levels'][number]) =>
    `${l.name.trim()}\n${l.when.trim()}\n${String(l.success ?? null)}`;
  return (
    a.skillRoll.trim() === b.skillRoll.trim() &&
    a.skillTarget.trim() === b.skillTarget.trim() &&
    a.statRoll.trim() === b.statRoll.trim() &&
    a.statTarget.trim() === b.statTarget.trim() &&
    a.compare === b.compare &&
    a.levels.map(level).join('\n\n') === b.levels.map(level).join('\n\n')
  );
}
