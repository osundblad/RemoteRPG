import { Document, isMap, isScalar, isSeq } from 'yaml';
import { flag, isRecord, shown, unknownKeys } from './plain-values';
import { holdsNumbers, isAttributeNumber, sameAttributeValue } from './attributes';
import { attributesKeyOf } from './sheet-yaml';
import { flowEntries, gearSections, readGear } from './gear-yaml';
import {
  CampaignSkill,
  CampaignStat,
  CampaignState,
  DERIVED_SECTIONS,
  DerivedSection,
  DerivedValue,
  GameTime,
  Gear,
  GearInput,
  HitPoints,
  InitiativeRules,
  MAX_FIELD_CHOICES,
  MAX_FIELD_KEY,
  MAX_FIELD_LABEL,
  MAX_FIELD_VALUE,
  MAX_SHEET_FIELDS,
  SheetField,
  SheetLayout,
  StateCountsAt,
  StatModifierStyle,
  DEFAULT_DISTANCES,
  DEFAULT_TESTS,
  Distances,
  TestCheck,
  TestDifficulty,
  TestLevel,
  TestRules,
  Resource,
  Rest,
} from './models';
import { sheetLayoutFromFile, sheetLayoutToFile } from './sheet-layout-yaml';
import { groupComments, skillsWithGroups } from './skill-groups';
import { entryAsWritten, readYamlMap, WRITTEN_NUMBERS, WrittenNumber } from './yaml-map';
import {
  MAX_ABBREVIATION,
  MAX_DERIVED,
  MAX_DERIVED_NAME,
  MAX_INITIATIVE_FORMULA,
  MAX_INITIATIVE_TIES,
  MAX_NAME,
  MAX_SKILL_ENTRIES,
  MAX_SKILLS,
  MAX_STATES,
  MAX_STATS,
} from './rules-limits';
import { readHitPoints, tableEntry } from './hit-location-yaml';
import { countFormula, DEFAULT_INITIATIVE } from './initiative-presets';
import { sameTestRules } from './test-presets';
import { distancesEntry, readDistances } from './distances-file';
import { readTime, timeEntry, TimeLengths } from './time-file';
import { readResources, readRests, resourcesEntry } from './resources-yaml';
const DEFAULT_ICON = 'stunned';

/** The version of the rules files this app writes; a newer one is refused, a missing one is the first. */
export const RULES_FILE_VERSION = 1;

const KEYS = [
  'version',
  'stats',
  'stat modifier style',
  'skills',
  'attributes',
  // what files called the attributes before
  'fields',
  'track experience',
  'states',
  'hit points',
  'gear',
  'weapons',
  'derived values',
  'resources',
  'rests',
  'initiative',
  'tests',
  'distances',
  'time',
  'sheet layout',
  'sheet panel layout',
];
const DERIVED_KEYS = ['section', 'formula'];
const STAT_MODIFIER_STYLES: readonly StatModifierStyle[] = ['DELTA', 'STRUCK', 'CHEVRON'];
const STATE_KEYS = ['icon', 'turns', 'may act', 'counts down'];
/** When a state's turns count down, by the words a file writes. */
const COUNTS_DOWN_WORDS: Record<string, StateCountsAt> = {
  'new round': 'NEW_ROUND',
  'turn start': 'TURN_START',
  'turn end': 'TURN_END',
};

/** The initiative settings whose values are one of a few, by key: the words a file writes, and what each stands for. */
const INITIATIVE_WORDS = {
  value: { roll: 'ROLL', typed: 'TYPED', cards: 'CARDS' },
  deck: { '1-10': 'ONE_TO_TEN', '54 cards': 'PLAYING_CARDS' },
  shuffle: {
    'every round': 'EVERY_ROUND',
    'after a joker': 'AFTER_JOKER',
    'when out': 'WHEN_OUT',
  },
  when: { once: 'ONCE', 'every round': 'EVERY_ROUND' },
  order: { 'highest first': 'HIGHEST_FIRST', 'lowest first': 'LOWEST_FIRST' },
  'last tie': {
    'as placed': 'AS_PLACED',
    'pcs first': 'PCS_FIRST',
    'npcs first': 'NPCS_FIRST',
    'roll again': 'ROLL_AGAIN',
  },
  'npcs alike': { 'one each': 'EACH', 'one per name': 'BY_NAME' },
  surprise: {
    nothing: 'NOTHING',
    'skip first turn': 'SKIP_FIRST_TURN',
    'other formula': 'OTHER_FORMULA',
  },
} as const;
type InitiativeWordKey = keyof typeof INITIATIVE_WORDS;
/** Where each of those settings goes in the rules. */
const INITIATIVE_WORD_FIELDS = {
  value: 'value',
  deck: 'deck',
  shuffle: 'shuffle',
  when: 'when',
  order: 'order',
  'last tie': 'lastTie',
  'npcs alike': 'npcsAlike',
  surprise: 'surprise',
} as const satisfies Record<InitiativeWordKey, keyof InitiativeRules>;
/** The initiative settings that are yes or no, and where each goes. */
const INITIATIVE_FLAGS = {
  'players roll': 'playersRoll',
  'npc values gm only': 'npcValuesGmOnly',
  'round starts itself': 'roundStartsItself',
  swap: 'swap',
  'keep card': 'keepCard',
} as const satisfies Record<string, keyof InitiativeRules>;
const INITIATIVE_KEYS = [
  'value',
  'deck',
  'shuffle',
  'cards drawn',
  'formula',
  'without sheet',
  'when',
  'order',
  'ties',
  'last tie',
  'npcs alike',
  'turns',
  'players roll',
  'npc values gm only',
  'surprise',
  'surprised formula',
  'round starts itself',
  'swap',
  'keep card',
];

/**
 * What a campaign settings file gives the campaign (without ids), and the entries left out because they could not be
 * used.
 */
export interface CampaignSettings {
  stats: CampaignStat[];
  statModifierStyle: StatModifierStyle;
  skills: CampaignSkill[];
  trackExperience: boolean;
  states: CampaignState[];
  hitPoints: HitPoints;
  /** The library of gear, with stats by abbreviation: they get ids once the stats are saved. */
  gear: GearInput[];
  /** The library's weapons, likewise. */
  weapons: GearInput[];
  /** What every sheet shows worked out from its stats. */
  derivedValues: DerivedValue[];
  /** What each sheet can say besides its stats, such as a race. */
  fields: SheetField[];
  /** What sheets spend and get back (without ids: they get the campaign's of the same names). */
  resources: Resource[];
  /** The rests that bring them back; the one plain Rest when the file has none. */
  rests: Rest[];
  /** How the fights decide who acts when; null when the campaign does not use initiative. */
  initiative: InitiativeRules | null;
  /** How the tests rolled from the sheets are rolled and judged; the defaults when the file has none. */
  tests: TestRules;
  /** How long a square is and how diagonals count; the defaults when the file has none. */
  distances: Distances;
  /** How long a round, a turn outside fights and each rest take in in-game time; the defaults when the file has none. */
  time: TimeLengths;
  /** How the sheets are laid out; null for the default layout. */
  sheetLayout: SheetLayout | null;
  /** How the Sheet panel shows them; null for as the full sheet. */
  sheetPanelLayout: SheetLayout | null;
  ignored: string[];
}

/** A campaign settings file read: what it gives the campaign, or, when it is not a settings file at all, why. */
export type CampaignSettingsFile =
  ({ ok: true } & CampaignSettings) | { ok: false; problems: string[] };

/**
 * The campaign's stats, skills, PC/NPC states and hit point settings as a file, e.g.
 *
 * <pre>
 * stats:
 *   STR: Strength
 * stat modifier style: delta
 * skills:
 *   # Perception
 *   - Listen
 *   - Spot Hidden
 * track experience: true
 * states:
 *   Stunned:
 *     icon: stunned
 *     turns: true
 *     may act: false
 *     counts down: turn end
 * hit points:
 *   track: true
 *   total hp: true
 *   hit locations: true
 *   locations reduce total: true
 *   armor: true
 *   tables:
 *     Humanoid:
 *       die: 20
 *       total hp box: 0,0,2,2
 *       locations:
 *         1:
 *           name: Right leg
 *           rolls: 1-3
 *           box: 2,6,2,2.5
 *         7:
 *           name: Head
 *           rolls: 19-20
 *     Four-legged animal:
 *       die: { Melee: 10, Ranged: 6 }
 *       locations:
 *         1: { name: Hind legs, rolls: { Melee: 1-4, Ranged: 1-2 } }
 * gear:
 *   Chain byrnie: { ap: { 3: 5, 4: 5, 5: 4 } }
 *   Dragonskin: { ap: 6, stats: { CHA: -4 } }
 * weapons:
 *   Broadsword: { damage: 1D8+1, durability: 12, type: melee }
 * derived values:
 *   Damage bonus:
 *     section: weapons
 *     formula: "$STR + $SIZ > 24 ? '+1D4' : ''"
 * resources:
 *   Magic points: { max: $POW, rest: Long rest }
 *   Spell slots 1st: { max: own, rest: Long rest }
 *   Death saves failed: { max: 3, for: pcs, rest: Long rest, counts up: true }
 *   Inspiration: { max: 1, for: pcs, everyone sees it: true }
 * rests:
 *   Short rest:
 *   Long rest: { heals: true }
 * initiative:
 *   value: roll
 *   formula: d20 + floor(($DEX - 10) / 2)
 *   without sheet: d20
 *   when: once
 *   order: highest first
 *   ties: [$DEX]
 *   last tie: as placed
 *   npcs alike: one per name
 *   players roll: true
 *   npc values gm only: true
 *   surprise: skip first turn
 *   round starts itself: false
 *   swap: false
 * tests:
 *   skill roll: d100
 *   skill target: $value
 *   stat roll: d100
 *   stat target: $value * 5
 *   compare: at most
 *   levels:
 *     Critical: { when: "$roll <= max(1, round($target / 20))", success: true }
 *     Fumble: { when: $roll >= 96, success: false }
 * distances:
 *   square: 5 ft
 *   diagonals: alternate
 * time:
 *   round: 6 seconds
 *   rests: { Short rest: 1 hour, Long rest: 8 hours }
 * sheet layout:
 *   - row:
 *       - stats: { columns: 2 }
 *       - Perception: { width: 240px }
 *   - weapons
 * </pre>
 *
 * The file starts with its {@code version} (missing in the first files; a newer one is refused). The hit location
 * tables are keyed by name, which sheet files use too; the first is the one of sheets without a
 * table of their own. A file from before there could be several tables gives the die, total hp box and locations of
 * a single one among the hit points; that table is called Humanoid. Hit locations are keyed by their number, unique in
 * the table, which sheet files use too and which stays when a location is renamed or moved. A location placed in the
 * figure of a body has its box (x, y, width and height in grid cells, in halves), and so may Total HP. A table rolled
 * for in several ways (melee, ranged, ...) has the die of each by name, and each location its rolls of each by name,
 * leaving out a roll that never hits it; one rolled for in a single way has just its die, and each location its rolls.
 * Stats are keyed by abbreviation, as in sheet files. Stat modifier style is how sheets show a stat temporarily
 * lowered or raised: chevron (the default, left out), delta or struck. A group of skills is a comment above its first skill. Track
 * experience tells whether PCs/NPCs collect experience in their skills. A state that lasts turns says when they count
 * down (counts down: turn start or turn end, in a fight at its PC/NPC's turn; left out for new round, the default).
 * Stats, states and hit locations are in the campaign's order; a
 * location hit by a single roll has just that number as its rolls. Armor (armor points; left out when off) needs hit
 * points. Gear and weapons are written as in sheet files, without on. The sheet layout (see {@link sheetLayoutToFile})
 * is left out when the campaign uses the default one, and so is the panel's when it is as the full sheet. Initiative
 * (left out when the campaign does not use it) has each setting in words; an empty formula without a sheet means those
 * values are typed, and the surprised formula is left out when it is the formula. Turns (a round, by the sheet) are
 * left out when they are 1. The deck (1-10 or 54 cards), when it is shuffled (every round, after a joker, when out),
 * the cards drawn (left out when 1) and keep card are written only when the values are drawn (value: cards). Tests
 * (left out when they are the defaults) have every setting, a blank target meaning none; a level's success is left
 * out when the level only marks the roll. Distances (left out when they are the defaults, squares of 1.5 m with each
 * diagonal counting 1, cones of 53°) have the square's length and unit (just a number: squares only), how diagonals
 * count (each counts 1, alternate (1, 2, 1) or true distance) and, when they are not 53°, the cones' angle in degrees
 * (90). Resources and rests are written as {@link resourcesEntry} says, and the time's lengths as {@link timeEntry}
 * says.
 */
export function campaignSettingsToYaml(
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  states: readonly CampaignState[],
  hitPoints: HitPoints,
  trackExperience = false,
  statModifierStyle: StatModifierStyle = 'CHEVRON',
  gear: readonly Gear[] = [],
  derivedValues: readonly DerivedValue[] = [],
  sheetLayout: SheetLayout | null = null,
  sheetPanelLayout: SheetLayout | null = null,
  fields: readonly SheetField[] = [],
  initiative: InitiativeRules | null = null,
  tests: TestRules = DEFAULT_TESTS,
  distances: Distances = DEFAULT_DISTANCES,
  resources: readonly Resource[] = [],
  rests: readonly Rest[] = [],
  time: GameTime | null = null,
): string {
  const file = {
    version: RULES_FILE_VERSION,
    stats: stats.length ? Object.fromEntries(stats.map((s) => [s.abbreviation, s.name])) : null,
    ...(statModifierStyle !== 'CHEVRON'
      ? { 'stat modifier style': statModifierStyle.toLowerCase() }
      : {}),
    skills: skills.length ? skills.filter((s) => !s.group).map((s) => s.name) : null,
    // Each attribute by key: its label, type and choices, when it has them.
    ...(fields.length
      ? {
          attributes: new Map(
            fields.map((f) => {
              const entry = {
                ...(f.label?.trim() ? { label: f.label.trim() } : {}),
                ...(holdsNumbers(f) ? { type: 'number' } : {}),
                ...(f.choices?.length
                  ? {
                      choices: f.choices.map((c) =>
                        holdsNumbers(f) && isAttributeNumber(c) ? new WrittenNumber(c) : c,
                      ),
                    }
                  : {}),
              };
              return [f.key, Object.keys(entry).length ? entry : null];
            }),
          ),
        }
      : {}),
    ...(trackExperience ? { 'track experience': true } : {}),
    states: states.length
      ? Object.fromEntries(
          states.map((s) => [
            s.name,
            {
              icon: s.icon,
              turns: s.hasDuration,
              'may act': s.mayAct,
              ...(s.hasDuration && s.countsAt && s.countsAt !== 'NEW_ROUND'
                ? { 'counts down': countsDownWord(s.countsAt) }
                : {}),
            },
          ]),
        )
      : null,
    'hit points': {
      track: hitPoints.enabled,
      'total hp': hitPoints.totalHpUsed,
      'hit locations': hitPoints.hitLocationsUsed,
      'locations reduce total': hitPoints.locationsReduceTotal,
      ...(hitPoints.armorEnabled ? { armor: true } : {}),
      // Written only when off, as rolling in the Dice log is the default.
      ...(hitPoints.hitRollsInLog === false ? { 'rolls in dice log': false } : {}),
      tables: hitPoints.tables.length
        ? new Map(hitPoints.tables.map((t) => [t.name, tableEntry(t)]))
        : null,
    },
  };
  Object.assign(file, gearSections(gear, stats));
  if (derivedValues.length) {
    (file as Record<string, unknown>)['derived values'] = new Map(
      derivedValues.map((d) => [d.name, { section: d.section, formula: d.formula }]),
    );
  }
  Object.assign(file, resourcesEntry(resources, rests));
  if (initiative) {
    (file as Record<string, unknown>)['initiative'] = initiativeEntry(initiative);
  }
  if (!sameTestRules(tests, DEFAULT_TESTS)) {
    (file as Record<string, unknown>)['tests'] = testsEntry(tests);
  }
  const distancesWritten = distancesEntry(distances);
  if (distancesWritten) {
    (file as Record<string, unknown>)['distances'] = distancesWritten;
  }
  const timeWritten = timeEntry(time);
  if (timeWritten) {
    (file as Record<string, unknown>)['time'] = timeWritten;
  }
  if (sheetLayout?.children.length) {
    (file as Record<string, unknown>)['sheet layout'] = sheetLayoutToFile(sheetLayout);
  }
  if (sheetPanelLayout?.children.length) {
    (file as Record<string, unknown>)['sheet panel layout'] = sheetLayoutToFile(sheetPanelLayout);
  }
  const doc = new Document(file, { customTags: (tags) => [...tags, WRITTEN_NUMBERS] });
  groupComments(doc.get('skills', true), skills);
  flowEntries(doc, 'gear');
  flowEntries(doc, 'weapons');
  flowEntries(doc, 'resources');
  flowEntries(doc, 'rests');
  // the rests' lengths on one line, as the bundled files write them
  const restLengths = doc.getIn(['time', 'rests'], true);
  if (isMap(restLengths)) {
    restLengths.flow = true;
  }
  for (const list of ['levels', 'difficulties']) {
    const entries = doc.getIn(['tests', list], true);
    if (isSeq(entries)) {
      entries.items.forEach((entry) => {
        if (isMap(entry)) {
          entry.flow = true;
        }
      });
    }
  }
  return doc.toString({ nullStr: '' });
}

/** The words a file writes for how a test's roll is compared with its target. */
const COMPARE_WORDS: Record<string, TestRules['compare']> = {
  'at most': 'AT_MOST',
  'at least': 'AT_LEAST',
};
const TESTS_KEYS = [
  'skill roll',
  'skill target',
  'stat roll',
  'stat target',
  'compare',
  'levels',
  'difficulties',
];
const LEVEL_KEYS = ['name', 'when', 'success', 'confirm'];
const CHECK_KEYS = ['roll', 'target'];
const DIFFICULTY_KEYS = ['name', 'target', 'first'];
/** As the server: how many levels and difficulties, and how long a name. */
const MAX_TEST_LEVELS = 10;
const MAX_TEST_DIFFICULTIES = 10;
const MAX_LEVEL_NAME = 40;

/**
 * The test rules as the file has them: every setting, then the levels and the difficulties as lists, each entry on a
 * line of its own; what an entry leaves at its default left out.
 */
function testsEntry(rules: TestRules): Record<string, unknown> {
  const check = (c: TestCheck) => ({ roll: c.roll, target: c.target });
  return {
    'skill roll': rules.skillRoll,
    'skill target': rules.skillTarget,
    'stat roll': rules.statRoll,
    'stat target': rules.statTarget,
    compare: Object.keys(COMPARE_WORDS).find((w) => COMPARE_WORDS[w] === rules.compare),
    ...(rules.difficulties.length
      ? {
          difficulties: rules.difficulties.map((d) => ({
            name: d.name,
            ...(d.target ? { target: d.target } : {}),
            ...(d.first ? { first: check(d.first) } : {}),
          })),
        }
      : {}),
    ...(rules.levels.length
      ? {
          levels: rules.levels.map((l) => ({
            ...(l.name ? { name: l.name } : {}),
            when: l.when,
            ...(l.success === null ? {} : { success: l.success }),
            ...(l.confirm
              ? {
                  confirm: {
                    ...check(l.confirm),
                    ...(l.confirmedBy === 'FAILURE' ? { 'confirmed by': 'failure' } : {}),
                  },
                }
              : {}),
          })),
        }
      : {}),
  };
}

/**
 * The file's tests: missing, the defaults; a setting left out is the default's. A formula that is not text or a
 * number, an unknown comparison, and levels and difficulties that are not whole or are beyond the server's limits,
 * are left out. The server checks the formulas.
 */
function readTests(value: unknown, ignored: string[]): TestRules {
  if (value === undefined || value === null) {
    return DEFAULT_TESTS;
  }
  if (!isRecord(value)) {
    ignored.push(`tests ${shown(value)}`);
    return DEFAULT_TESTS;
  }
  ignored.push(...unknownKeys(value, TESTS_KEYS).map((k) => `tests ${k}`));
  const formula = (key: string, fallback: string): string => {
    const given = value[key];
    if (given === undefined) {
      return fallback;
    }
    if (given === null) {
      return '';
    }
    if (typeof given !== 'string' && typeof given !== 'number') {
      ignored.push(`tests ${key} ${shown(given)}`);
      return fallback;
    }
    return String(given).trim();
  };
  const compareWord = value['compare'];
  const compare =
    compareWord === undefined ? undefined : COMPARE_WORDS[String(compareWord).trim().toLowerCase()];
  if (compareWord !== undefined && !compare) {
    ignored.push(`tests compare ${shown(compareWord)}`);
  }
  return {
    skillRoll: formula('skill roll', DEFAULT_TESTS.skillRoll) || DEFAULT_TESTS.skillRoll,
    skillTarget: formula('skill target', DEFAULT_TESTS.skillTarget),
    statRoll: formula('stat roll', DEFAULT_TESTS.statRoll) || DEFAULT_TESTS.statRoll,
    statTarget: formula('stat target', DEFAULT_TESTS.statTarget),
    compare: compare ?? DEFAULT_TESTS.compare,
    levels: readTestLevels(value['levels'], ignored),
    difficulties: readTestDifficulties(value['difficulties'], ignored),
  };
}

/** Text or a number, as a formula is written; anything else undefined. */
function formulaText(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : undefined;
}

/** { roll, target }, both needed, or undefined (said in {@code ignored} when it is there but not whole). */
function readTestCheck(value: unknown, what: string, ignored: string[]): TestCheck | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    ignored.push(`${what} ${shown(value)}`);
    return undefined;
  }
  const roll = formulaText(value['roll']);
  const target = formulaText(value['target']);
  if (!roll || !target) {
    ignored.push(what);
    return undefined;
  }
  return { roll, target };
}

/**
 * A list of { name, when, success, confirm }, or (as files had them before) a map of name: { when, success }. Success
 * true or false, or left out for a level that only marks the roll; the name left out only by a level that decides the
 * success. The confirmation is { roll, target, confirmed by: success or failure }.
 */
function readTestLevels(value: unknown, ignored: string[]): TestLevel[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) && !isRecord(value)) {
    ignored.push('tests levels');
    return [];
  }
  const entries: [unknown, unknown][] = Array.isArray(value)
    ? value.map((entry) => [isRecord(entry) ? entry['name'] : undefined, entry])
    : Object.entries(value);
  const levels: TestLevel[] = [];
  entries.forEach(([key, entry], index) => {
    const name = key === undefined || key === null ? '' : String(key).trim();
    const what = `tests level ${name || index + 1}`;
    if (!isRecord(entry)) {
      ignored.push(`${what} ${shown(entry)}`);
      return;
    }
    const keys = Array.isArray(value) ? LEVEL_KEYS : LEVEL_KEYS.filter((k) => k !== 'name');
    ignored.push(...unknownKeys(entry, keys).map((k) => `${what} ${k}`));
    const when = formulaText(entry['when']);
    if (!when) {
      ignored.push(`${what} when ${shown(entry['when'])}`);
      return;
    }
    const success = entry['success'];
    if (success !== undefined && success !== null && typeof success !== 'boolean') {
      ignored.push(`${what} success ${shown(success)}`);
    }
    const decides = typeof success === 'boolean';
    if (name.length > MAX_LEVEL_NAME || (!name && !decides) || levels.length >= MAX_TEST_LEVELS) {
      ignored.push(what);
      return;
    }
    const confirm = readTestCheck(entry['confirm'], `${what} confirm`, ignored);
    const by = isRecord(entry['confirm']) ? entry['confirm']['confirmed by'] : undefined;
    if (isRecord(entry['confirm'])) {
      ignored.push(
        ...unknownKeys(entry['confirm'], [...CHECK_KEYS, 'confirmed by']).map(
          (k) => `${what} confirm ${k}`,
        ),
      );
    }
    const byWord = by === undefined || by === null ? 'success' : String(by).trim().toLowerCase();
    if (byWord !== 'success' && byWord !== 'failure') {
      ignored.push(`${what} confirm confirmed by ${shown(by)}`);
    }
    levels.push({
      name,
      when,
      success: decides ? success : null,
      ...(confirm ? { confirm, confirmedBy: byWord === 'failure' ? 'FAILURE' : 'SUCCESS' } : {}),
    });
  });
  return levels;
}

/** A list of { name, target, first: { roll, target } }: names of their own, the target and first roll optional. */
function readTestDifficulties(value: unknown, ignored: string[]): TestDifficulty[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    ignored.push('tests difficulties');
    return [];
  }
  const names = new Set<string>();
  const difficulties: TestDifficulty[] = [];
  value.forEach((entry, index) => {
    const name = isRecord(entry) ? (formulaText(entry['name']) ?? '') : '';
    const what = `tests difficulty ${name || index + 1}`;
    if (!isRecord(entry)) {
      ignored.push(`${what} ${shown(entry)}`);
      return;
    }
    ignored.push(...unknownKeys(entry, DIFFICULTY_KEYS).map((k) => `${what} ${k}`));
    if (
      !name ||
      name.length > MAX_LEVEL_NAME ||
      names.has(name.toLowerCase()) ||
      difficulties.length >= MAX_TEST_DIFFICULTIES
    ) {
      ignored.push(what);
      return;
    }
    const target = entry['target'];
    if (target !== undefined && target !== null && formulaText(target) === undefined) {
      ignored.push(`${what} target ${shown(target)}`);
    }
    const first = readTestCheck(entry['first'], `${what} first`, ignored);
    names.add(name.toLowerCase());
    difficulties.push({ name, target: formulaText(target) ?? '', ...(first ? { first } : {}) });
  });
  return difficulties;
}

/** The initiative rules as the file has them: every setting, in words; the surprised formula only when there is one. */
function initiativeEntry(rules: InitiativeRules): Record<string, unknown> {
  const word = (key: InitiativeWordKey) => {
    const value = rules[INITIATIVE_WORD_FIELDS[key]];
    return Object.entries(INITIATIVE_WORDS[key]).find(([, v]) => v === value)?.[0];
  };
  const cards = rules.value === 'CARDS';
  const cardsDrawn = countFormula(rules.cardsDrawn);
  const turns = countFormula(rules.turns);
  return {
    value: word('value'),
    ...(cards ? { deck: word('deck'), shuffle: word('shuffle') } : {}),
    ...(cards && cardsDrawn !== '1' ? { 'cards drawn': cardsDrawn } : {}),
    formula: rules.formula,
    'without sheet': rules.withoutSheet,
    when: word('when'),
    order: word('order'),
    ...(rules.ties.length ? { ties: [...rules.ties] } : {}),
    'last tie': word('last tie'),
    'npcs alike': word('npcs alike'),
    ...(turns !== '1' ? { turns } : {}),
    'players roll': rules.playersRoll,
    'npc values gm only': rules.npcValuesGmOnly,
    surprise: word('surprise'),
    ...(rules.surprisedFormula ? { 'surprised formula': rules.surprisedFormula } : {}),
    'round starts itself': rules.roundStartsItself,
    swap: rules.swap,
    ...(cards ? { 'keep card': rules.keepCard } : {}),
  };
}

/**
 * The file's initiative: missing, empty or false, the campaign does not use it; true, it does by the defaults; a map
 * of settings, by those, each missing one at its default (as the server fills them in). A setting of an unknown word,
 * a formula longer than the server takes and tie-breakers past the third are left out; the server checks what the
 * formulas read.
 */
function readInitiative(value: unknown, ignored: string[]): InitiativeRules | null {
  if (value === undefined || value === null || value === false) {
    return null;
  }
  if (value === true) {
    return { ...DEFAULT_INITIATIVE };
  }
  if (!isRecord(value)) {
    ignored.push(`initiative ${shown(value)}`);
    return null;
  }
  ignored.push(...unknownKeys(value, INITIATIVE_KEYS).map((k) => `initiative ${k}`));
  const rules: InitiativeRules = { ...DEFAULT_INITIATIVE, ties: [] };
  const set = rules as unknown as Record<string, unknown>;
  for (const key of Object.keys(INITIATIVE_WORDS) as InitiativeWordKey[]) {
    const given = value[key];
    if (given === undefined || given === null) {
      continue;
    }
    const known = initiativeWord(key, given);
    if (known) {
      set[INITIATIVE_WORD_FIELDS[key]] = known;
    } else {
      ignored.push(`initiative ${key} ${shown(given)}`);
    }
  }
  for (const key of Object.keys(INITIATIVE_FLAGS) as (keyof typeof INITIATIVE_FLAGS)[]) {
    const field = INITIATIVE_FLAGS[key];
    rules[field] = flag(value, key, DEFAULT_INITIATIVE[field], 'initiative', ignored);
  }
  const formula = initiativeFormula(value, 'formula', ignored);
  if (formula) {
    rules.formula = formula;
  }
  // Empty, or null, is a value typed; missing is the default.
  if (value['without sheet'] === null) {
    rules.withoutSheet = '';
  } else {
    rules.withoutSheet = initiativeFormula(value, 'without sheet', ignored) ?? rules.withoutSheet;
  }
  rules.surprisedFormula = initiativeFormula(value, 'surprised formula', ignored) || null;
  rules.cardsDrawn = countFormula(initiativeFormula(value, 'cards drawn', ignored));
  rules.turns = countFormula(initiativeFormula(value, 'turns', ignored));
  const ties = value['ties'];
  const listed = Array.isArray(ties) ? ties : ties === undefined || ties === null ? [] : [ties];
  for (const tie of listed) {
    const text = typeof tie === 'string' || typeof tie === 'number' ? String(tie).trim() : '';
    if (!text || text.length > MAX_INITIATIVE_FORMULA || rules.ties.length >= MAX_INITIATIVE_TIES) {
      ignored.push(`initiative tie ${shown(tie)}`);
      continue;
    }
    rules.ties.push(text);
  }
  return rules;
}

/** The setting's word, ignoring case, as the file writes it or as the rules name it (HIGHEST_FIRST); null if neither. */
function initiativeWord(key: InitiativeWordKey, given: unknown): string | null {
  if (typeof given !== 'string') {
    return null;
  }
  const word = given.trim().toLowerCase().replace(/_/g, ' ');
  const words: Record<string, string> = INITIATIVE_WORDS[key];
  return (
    words[word] ??
    Object.values(words).find((v) => v.toLowerCase().replace(/_/g, ' ') === word) ??
    null
  );
}

/** A formula of the initiative settings, trimmed; null when missing, or left out as not a formula. */
function initiativeFormula(
  fields: Record<string, unknown>,
  key: string,
  ignored: string[],
): string | null {
  const given = fields[key];
  if (given === undefined || given === null) {
    return null;
  }
  const text = typeof given === 'string' || typeof given === 'number' ? String(given).trim() : null;
  if (text === null || text.length > MAX_INITIATIVE_FORMULA) {
    ignored.push(`initiative ${key} ${shown(given)}`);
    return null;
  }
  return text;
}

/**
 * Reads a campaign settings file. It replaces the campaign's settings, so what it leaves out is empty: no stats, no states, hit
 * points not tracked, no Total HP and no hit locations, and experience not tracked. Entries that cannot be used (unknown keys and icons, values of
 * the wrong kind, names used twice, rolls off the die or shared with an earlier location) are left out; only a file
 * that is not YAML, or not a list of entries, is refused.
 */
export function campaignSettingsFromYaml(
  text: string,
  icons: readonly string[],
): CampaignSettingsFile {
  const read = readYamlMap(text, 'The file must list stats, states and hit points.');
  if (!read.ok) {
    return read;
  }
  const { doc, file } = read;
  const version = file['version'];
  if (version !== undefined && !(typeof version === 'number' && version <= RULES_FILE_VERSION)) {
    return {
      ok: false,
      problems: [
        `It was made by a newer version of RemoteRPG (rules file version ${String(version)}).`,
      ],
    };
  }
  const ignored: string[] = unknownKeys(file, KEYS);
  const attributesKey = attributesKeyOf(file, ignored);
  const gearNames = new Set<string>();
  const skills = readSkills(doc, text, ignored);
  const stats = readStats(file['stats'], ignored);
  const names = {
    groups: skills.filter((s) => s.group).map((s) => s.name),
    stats: stats.map((s) => s.abbreviation),
  };
  return {
    ok: true,
    stats,
    statModifierStyle: readStatModifierStyle(file['stat modifier style'], ignored),
    skills,
    trackExperience: readTrackExperience(file['track experience'], ignored),
    states: readStates(file['states'], icons, ignored),
    hitPoints: readHitPoints(doc, file['hit points'], ignored),
    gear: readGear(file['gear'], ignored, gearNames),
    weapons: readGear(file['weapons'], ignored, gearNames, true),
    derivedValues: readDerivedValues(file['derived values'], ignored),
    initiative: readInitiative(file['initiative'], ignored),
    tests: readTests(file['tests'], ignored),
    distances: readDistances(file['distances'], ignored),
    time: readTime(file['time'], ignored),
    fields: readAttributes(entryAsWritten(doc, attributesKey), attributesKey, ignored),
    ...readResourcesAndRests(file, ignored),
    sheetLayout: sheetLayoutFromFile(file['sheet layout'], names, ignored),
    sheetPanelLayout: sheetLayoutFromFile(file['sheet panel layout'], names, ignored),
    ignored,
  };
}

/** The resources of a file, read after its rests, which they name. */
function readResourcesAndRests(
  file: Record<string, unknown>,
  ignored: string[],
): { resources: Resource[]; rests: Rest[] } {
  const rests = readRests(file['rests'], ignored);
  return { resources: readResources(file['resources'], rests, ignored), rests };
}

/**
 * Name: { section, formula }; a missing section is stats. Values without a formula, with an unknown section, with a
 * name used twice (ignoring case) or too long, and those beyond the server's limit, are left out. The server checks
 * the formulas.
 */
function readDerivedValues(value: unknown, ignored: string[]): DerivedValue[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('derived values');
    return [];
  }
  const names = new Set<string>();
  const result: DerivedValue[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (!name || name.length > MAX_DERIVED_NAME || names.has(name.toLowerCase())) {
      ignored.push(`derived value ${key}`);
      continue;
    }
    if (!isRecord(entry)) {
      ignored.push(`derived value ${name} ${shown(entry)}`);
      continue;
    }
    ignored.push(...unknownKeys(entry, DERIVED_KEYS).map((k) => `derived value ${name} ${k}`));
    const section = entry['section'] ?? 'stats';
    const formula = entry['formula'];
    if (typeof section !== 'string' || !DERIVED_SECTIONS.includes(section as DerivedSection)) {
      ignored.push(`derived value ${name} section ${shown(section)}`);
      continue;
    }
    if ((typeof formula !== 'string' && typeof formula !== 'number') || !String(formula).trim()) {
      ignored.push(`derived value ${name} formula ${shown(formula)}`);
      continue;
    }
    if (result.length >= MAX_DERIVED) {
      ignored.push(`derived value ${name}`);
      continue;
    }
    names.add(name.toLowerCase());
    result.push({ name, section: section as DerivedSection, formula: String(formula).trim() });
  }
  return result;
}

/**
 * The campaign's attributes, as written (see {@link entryAsWritten}) under {@code what}: Key: { label, type, choices },
 * or just the key; the type is text (when missing) or number. A key that is not a variable name, too long or used twice
 * (ignoring case), attributes beyond the server's limit, an unknown type, and choices that are too long, repeated or
 * not numbers when the type is, are left out. The server checks that no stat has the key.
 */
function readAttributes(value: unknown, what: string, ignored: string[]): SheetField[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push(what);
    return [];
  }
  const keys = new Set<string>();
  const result: SheetField[] = [];
  for (const [name, entry] of Object.entries(value)) {
    const key = name.trim();
    if (
      !/^\p{L}[\p{L}\p{Nd}_]*$/u.test(key) ||
      key.length > MAX_FIELD_KEY ||
      keys.has(key.toLowerCase()) ||
      result.length >= MAX_SHEET_FIELDS
    ) {
      ignored.push(`attribute ${name}`);
      continue;
    }
    if (entry !== null && entry !== undefined && !isRecord(entry)) {
      ignored.push(`attribute ${key} ${shown(entry)}`);
      continue;
    }
    const field: SheetField = { key, choices: [] };
    if (isRecord(entry)) {
      ignored.push(
        ...Object.keys(entry)
          .filter((k) => k !== 'label' && k !== 'type' && k !== 'choices')
          .map((k) => `attribute ${key} ${k}`),
      );
      const label = entry['label'];
      if (typeof label === 'string' && label.trim() && label.trim().length <= MAX_FIELD_LABEL) {
        field.label = label.trim();
      } else if (label !== undefined && label !== null) {
        ignored.push(`attribute ${key} label ${shown(label)}`);
      }
      const type = entry['type'];
      if (type === 'number') {
        field.type = 'NUMBER';
      } else if (type !== undefined && type !== null && type !== 'text') {
        ignored.push(`attribute ${key} type ${shown(type)}`);
      }
      const choices = entry['choices'];
      if (Array.isArray(choices)) {
        for (const choice of choices) {
          const text = typeof choice === 'string' ? choice.trim() : '';
          if (
            !text ||
            text.length > MAX_FIELD_VALUE ||
            (holdsNumbers(field) && !isAttributeNumber(text)) ||
            field.choices!.some((c) => sameAttributeValue(field, c, text)) ||
            field.choices!.length >= MAX_FIELD_CHOICES
          ) {
            ignored.push(`attribute ${key} choice ${shown(choice)}`);
            continue;
          }
          field.choices!.push(text);
        }
      } else if (choices !== undefined && choices !== null) {
        ignored.push(`attribute ${key} choices`);
      }
    }
    keys.add(key.toLowerCase());
    result.push(field);
  }
  return result;
}

function readTrackExperience(value: unknown, ignored: string[]): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`track experience ${shown(value)}`);
  }
  return false;
}

/** delta, struck or chevron, ignoring case; CHEVRON when missing or anything else. */
function readStatModifierStyle(value: unknown, ignored: string[]): StatModifierStyle {
  const style = typeof value === 'string' ? value.trim().toUpperCase() : '';
  const known = STAT_MODIFIER_STYLES.find((s) => s === style);
  if (known) {
    return known;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`stat modifier style ${shown(value)}`);
  }
  return 'CHEVRON';
}

/** Abbreviation: name; both needed, and neither used twice (ignoring case). */
function readStats(value: unknown, ignored: string[]): CampaignStat[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('stats');
    return [];
  }
  const stats: CampaignStat[] = [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  for (const [key, given] of Object.entries(value)) {
    const abbreviation = key.trim();
    const name = typeof given === 'string' ? given.trim() : '';
    const usable =
      abbreviation &&
      abbreviation.length <= MAX_ABBREVIATION &&
      name &&
      name.length <= MAX_NAME &&
      stats.length < MAX_STATS &&
      !stats.some((s) => same(s.abbreviation, abbreviation) || same(s.name, name));
    if (usable) {
      stats.push({ id: null, name, abbreviation });
    } else {
      ignored.push(
        given === null || given === undefined ? `stat ${key}` : `stat ${key} ${shown(given)}`,
      );
    }
  }
  return stats;
}

/** Skill names, none used twice (ignoring case), with the groups the comments among them name. */
function readSkills(doc: Document, text: string, ignored: string[]): CampaignSkill[] {
  const node = doc.get('skills', true);
  if (node === undefined || node === null || (isScalar(node) && node.value === null)) {
    return [];
  }
  if (!isSeq(node)) {
    ignored.push('skills');
    return [];
  }
  const skills: CampaignSkill[] = [];
  const names = new Set<string>();
  for (const entry of skillsWithGroups(doc, text)) {
    const value = entry.name;
    const name = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    const usable =
      name &&
      name.length <= MAX_NAME &&
      skills.length < MAX_SKILL_ENTRIES &&
      (entry.group || (names.size < MAX_SKILLS && !names.has(name.toLowerCase())));
    if (usable) {
      skills.push({ id: null, name, group: entry.group });
      if (!entry.group) {
        names.add(name.toLowerCase());
      }
    } else {
      ignored.push(`${entry.group ? 'skill group' : 'skill'} ${shown(value)}`);
    }
  }
  return skills;
}

function readStates(value: unknown, icons: readonly string[], ignored: string[]): CampaignState[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('states');
    return [];
  }
  const states: CampaignState[] = [];
  const names = new Set<string>();
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (
      !name ||
      name.length > MAX_NAME ||
      names.has(name.toLowerCase()) ||
      states.length >= MAX_STATES
    ) {
      ignored.push(`state ${key}`);
      continue;
    }
    const fields = entry === null ? {} : entry;
    if (!isRecord(fields)) {
      ignored.push(`state ${name}`);
      continue;
    }
    ignored.push(...unknownKeys(fields, STATE_KEYS).map((k) => `${name} ${k}`));
    names.add(name.toLowerCase());
    let icon = DEFAULT_ICON;
    if (fields['icon'] !== undefined && fields['icon'] !== null) {
      const given = String(fields['icon']).trim().toLowerCase();
      if (icons.includes(given)) {
        icon = given;
      } else {
        ignored.push(`${name} icon ${given}`);
      }
    }
    const hasDuration = flag(fields, 'turns', true, name, ignored);
    const countsAt = countsDown(fields['counts down'], name, ignored);
    states.push({
      id: null,
      name,
      icon,
      hasDuration,
      mayAct: flag(fields, 'may act', true, name, ignored),
      ...(hasDuration && countsAt !== 'NEW_ROUND' ? { countsAt } : {}),
    });
  }
  return states;
}

/** A state's counts down as the file writes it. */
function countsDownWord(countsAt: StateCountsAt): string {
  return Object.entries(COUNTS_DOWN_WORDS).find(([, v]) => v === countsAt)?.[0] ?? 'new round';
}

/**
 * When a state's turns count down, by the file's words (ignoring case) or the names the campaign gives them
 * (TURN_END); missing, at the new round, and so is a word not known, which is noted as left out.
 */
function countsDown(given: unknown, name: string, ignored: string[]): StateCountsAt {
  if (given === undefined || given === null) {
    return 'NEW_ROUND';
  }
  const word = typeof given === 'string' ? given.trim().toLowerCase().replace(/_/g, ' ') : '';
  const known =
    COUNTS_DOWN_WORDS[word] ??
    Object.values(COUNTS_DOWN_WORDS).find((v) => v.toLowerCase().replace(/_/g, ' ') === word);
  if (!known) {
    ignored.push(`${name} counts down ${shown(given)}`);
    return 'NEW_ROUND';
  }
  return known;
}

/**
 * The read settings with the ids of the campaign's stats of the same abbreviation, skills, groups and states of the
 * same names (ignoring case) and hit locations of the same numbers, so sheets keep their values and HP, and PCs and
 * NPCs their states, in those that stay; a renamed hit location stays.
 */
export function matchedToCampaign(
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  states: readonly CampaignState[],
  hitPoints: HitPoints,
  current: {
    stats: readonly CampaignStat[];
    skills: readonly CampaignSkill[];
    states: readonly CampaignState[];
    hitPoints: HitPoints;
  },
): {
  stats: CampaignStat[];
  skills: CampaignSkill[];
  states: CampaignState[];
  hitPoints: HitPoints;
} {
  const taken = new Set<string>();
  const skillId = (skill: CampaignSkill) => {
    const id =
      current.skills.find(
        (c) =>
          c.id &&
          !taken.has(c.id) &&
          c.group === skill.group &&
          c.name.trim().toLowerCase() === skill.name.toLowerCase(),
      )?.id ?? null;
    if (id) {
      taken.add(id);
    }
    return id;
  };
  const idOf = (list: readonly { id: string | null; name: string }[], name: string) =>
    list.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())?.id ?? null;
  return {
    stats: stats.map((s) => ({
      ...s,
      id:
        current.stats.find(
          (c) => c.abbreviation.trim().toLowerCase() === s.abbreviation.toLowerCase(),
        )?.id ?? null,
    })),
    skills: skills.map((s) => ({ ...s, id: skillId(s) })),
    states: states.map((s) => ({ ...s, id: idOf(current.states, s.name) })),
    hitPoints: {
      ...hitPoints,
      tables: hitPoints.tables.map((t) => {
        // A single table is the campaign's single table, also when renamed (or read from a file from before tables).
        const same =
          current.hitPoints.tables.find(
            (c) => c.name.trim().toLowerCase() === t.name.toLowerCase(),
          ) ??
          (hitPoints.tables.length === 1 && current.hitPoints.tables.length === 1
            ? current.hitPoints.tables[0]
            : undefined);
        const locations = same?.locations ?? [];
        return {
          ...t,
          id: same?.id ?? null,
          locations: t.locations.map((l) => ({
            ...l,
            id:
              l.number === null
                ? // TODO: remove matching by name with reading hit locations keyed by name.
                  idOf(locations, l.name)
                : (locations.find((c) => c.number === l.number)?.id ?? null),
          })),
        };
      }),
    },
  };
}
