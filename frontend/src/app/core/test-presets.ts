import { DEFAULT_TESTS, TestCheck, TestDifficulty, TestLevel, TestRules } from './models';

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
      skillTarget: 'clamp($value + $mod, 5, 95)',
      statTarget: 'clamp($value * 5 + $mod, 5, 95)',
      levels: [
        { name: 'Critical', when: '$roll <= max(1, round($target / 20))', success: true },
        { name: 'Special', when: '$roll <= round($target / 5)', success: true },
        { name: 'Fumble', when: '$roll >= 100 - floor((100 - $target) / 20)', success: false },
      ],
      difficulties: [
        { name: 'Normal', target: '' },
        { name: 'Easy', target: 'clamp($target * 2, 5, 95)' },
        { name: 'Hard', target: 'clamp(ceil($target / 2), 5, 95)' },
      ],
    },
    note:
      'A stat rolls under five times its value, and the modifier adds to the chance. 01-05 always succeeds and ' +
      '96-00 always fails, so a skill over 95 has the critical and special of 95, and Easy and Hard start from 95.',
  },
  {
    id: 'coc7',
    name: 'Call of Cthulhu 7e',
    rules: {
      ...DEFAULT_TESTS,
      statTarget: '$value',
      // The levels are of the skill itself, so a Hard roll still says how well it went.
      levels: [
        { name: 'Critical', when: '$roll == 1', success: true },
        { name: 'Fumble', when: '$roll == 100 || ($value < 50 && $roll >= 96)', success: false },
        { name: 'Extreme', when: '$roll <= floor($value / 5)', success: true },
        { name: 'Hard', when: '$roll <= floor($value / 2)', success: true },
      ],
      difficulties: [
        { name: 'Regular', target: '' },
        { name: 'Hard', target: 'floor($value / 2)' },
        { name: 'Extreme', target: 'floor($value / 5)' },
      ],
    },
    note:
      'Characteristics are rolled under as they are (0-99). A Hard or Extreme roll needs that level to succeed. ' +
      'Bonus and penalty dice are rolled by hand.',
  },
  {
    id: 'dod1985',
    name: 'Drakar och Demoner Expert 1985',
    rules: {
      skillRoll: '1T20',
      skillTarget: '$value + $mod',
      statRoll: '1T20',
      statTarget: '$value + $mod',
      compare: 'AT_MOST',
      levels: [
        // Perfekt: up to GL 19 a 1 confirmed under FV; from GL 20 a 1, or a 2 confirmed under FV - 20.
        {
          name: 'Perfekt',
          when: '$target >= 1 && $target <= 19 && $roll == 1',
          success: true,
          confirm: { roll: '1T20', target: '$value' },
          confirmedBy: 'SUCCESS',
        },
        { name: 'Perfekt', when: '$target >= 20 && $roll == 1', success: true },
        {
          name: 'Perfekt',
          when: '$target >= 20 && $roll == 2',
          success: true,
          confirm: { roll: '1T20', target: '$value - 20' },
          confirmedBy: 'SUCCESS',
        },
        // Fummel: under GL 1 at every 20; up to GL 19 a 20 confirmed over FV; from GL 20 two 20s in a row.
        { name: 'Fummel', when: '$target < 1 && $roll == 20', success: false },
        {
          name: 'Fummel',
          when: '$target >= 1 && $target <= 19 && $roll == 20',
          success: false,
          confirm: { roll: '1T20', target: '$value' },
          confirmedBy: 'FAILURE',
        },
        {
          name: 'Fummel',
          when: '$target >= 20 && $roll == 20',
          success: false,
          confirm: { roll: '1T20', target: '19' },
          confirmedBy: 'FAILURE',
        },
        // With FV 1 or more, a 1 always succeeds and a 20 always fails.
        { name: '', when: '$value >= 1 && $roll == 1', success: true },
        { name: '', when: '$value >= 1 && $roll == 20', success: false },
      ],
      difficulties: [
        { name: 'Normal', target: '' },
        { name: 'Lätt', target: '$value * 2 + $mod' },
        { name: 'Svår', target: 'floor($value / 2) + $mod' },
        { name: 'Kritisk', target: '', first: { roll: '1T20', target: '1' } },
      ],
    },
    note:
      'GL is the skill with the modifier. Särskilt slag and differensnummer are rolled by hand, as are ' +
      'category B skills (FV 0-5).',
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
      skillRoll: 'd20 + $value + $mod',
      skillTarget: '',
      statRoll: 'd20 + floor(($value - 10) / 2) + $mod',
      statTarget: '',
      compare: 'AT_LEAST',
      levels: [
        { name: 'Natural 20', when: '$dice == 20', success: null },
        { name: 'Natural 1', when: '$dice == 1', success: null },
      ],
      difficulties: [
        { name: 'No DC', target: '' },
        { name: 'DC 5', target: '5' },
        { name: 'DC 10', target: '10' },
        { name: 'DC 15', target: '15' },
        { name: 'DC 20', target: '20' },
        { name: 'DC 25', target: '25' },
        { name: 'DC 30', target: '30' },
      ],
    },
    note:
      'A skill is its whole bonus, as the sheets have it; a stat rolls its ability modifier. Without a DC the GM ' +
      'compares the total with one. Advantage is rolled by hand.',
  },
];

/** The preset the rules are, or null when they are none of them (custom). */
export function testPresetOf(rules: TestRules): TestPreset | null {
  return TEST_PRESETS.find((p) => sameTestRules(p.rules, rules)) ?? null;
}

/**
 * Whether two sets of rules roll and judge alike: the same formulas (trimmed), comparison, levels and difficulties in
 * order.
 */
export function sameTestRules(a: TestRules, b: TestRules): boolean {
  const check = (c: TestCheck | null | undefined) =>
    c ? `${c.roll.trim()}\t${c.target.trim()}` : '';
  const level = (l: TestLevel) =>
    [
      l.name.trim(),
      l.when.trim(),
      String(l.success ?? null),
      check(l.confirm),
      l.confirm ? (l.confirmedBy ?? 'SUCCESS') : '',
    ].join('\n');
  const difficulty = (d: TestDifficulty) =>
    [d.name.trim(), d.target.trim(), check(d.first)].join('\n');
  return (
    a.skillRoll.trim() === b.skillRoll.trim() &&
    a.skillTarget.trim() === b.skillTarget.trim() &&
    a.statRoll.trim() === b.statRoll.trim() &&
    a.statTarget.trim() === b.statTarget.trim() &&
    a.compare === b.compare &&
    a.levels.map(level).join('\n\n') === b.levels.map(level).join('\n\n') &&
    (a.difficulties ?? []).map(difficulty).join('\n\n') ===
      (b.difficulties ?? []).map(difficulty).join('\n\n')
  );
}
