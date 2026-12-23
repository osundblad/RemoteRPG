/**
 * A rolled term: dice (sides above 0) with what each counts (a die that exploded with ^ one less than it showed), or a
 * plain number; value includes the sign. The places in dice of those dropped (they do not count), of those that
 * exploded (the die after each is its explosion) and of the successes when the dice are counted; missing when none.
 */
export interface RolledTerm {
  sign: number;
  count: number;
  sides: number;
  dice: number[];
  value: number;
  dropped?: number[];
  exploded?: number[];
  successes?: number[];
}

/**
 * A part of a roll, named by a word or a text in quotes in the notation ("sb:" in "1T6+1 sb: +T4"); the first is
 * often unnamed. A formula's terms are the dice it rolled, its total worked out from them; a sum's are added up. A
 * test of a sum has what it was compared with.
 */
export interface RolledPart {
  label: string | null;
  terms: RolledTerm[];
  total: number;
  formula?: boolean;
  compared?: Compared | null;
}

/** The other side of a test such as "d20+5 >= 15": its operator and the sum it was compared with. */
export interface Compared {
  operator: string;
  terms: RolledTerm[];
  total: number;
}

/** The dice rolled for one PC in a roll for all PCs: its token and its name on the map. */
export interface PcRoll {
  tokenId: string;
  name: string;
  results: RollResult[];
}

/**
 * One of the separate rolls written together, e.g. the d6+1 of "d20 d20 d6+1": its parts and its own total. A test
 * ("d100 <= 45") has its success; a formula whose value is text, or a number that is not whole, has it as text. A
 * test rolled from a sheet may have a level beyond its success, such as "Critical" or "Fumble".
 */
export interface RollResult {
  parts: RolledPart[];
  total: number;
  success?: boolean | null;
  text?: string | null;
  level?: string | null;
}

/**
 * A roll of the dice in the campaign's log. A hidden roll is seen only by the GM and the one who rolled it. Each
 * separate roll written together has its own result. A roll for all PCs has the results for each PC in
 * {@link pcs}, sorted by name, and no results of its own.
 */
export interface Roll {
  id: string;
  participantId: string;
  /** The roller's name when they rolled. */
  name: string;
  /** What was rolled, as written, e.g. "2d6+1". */
  notation: string;
  /** One for "2d6+1", three for "d20 d20 d6+1"; none for a roll for all PCs. */
  results: RollResult[];
  hidden: boolean;
  /** When, as an ISO timestamp. */
  at: string;
  /** One result per PC for a roll for all PCs (missing or empty: an ordinary roll). */
  pcs?: PcRoll[];
  /** Made by a game master in the player view: hidden, and seen only by game masters, also in the player view. */
  preview?: boolean;
  /** What the roll was for, e.g. "Hit location of Orc"; missing or null for an ordinary roll. */
  label?: string | null;
  /** The token whose sheet it was rolled from, its name being {@link name}; missing for any other roll. */
  tokenId?: string | null;
  /**
   * A line that is no roll: a change to a resource everybody sees ("Hero · Bennies 3 → 2") or a rest; missing for a
   * roll. Such a line has no results.
   */
  note?: string | null;
  /** The note's change was taken back, so the line is struck through (missing: not). */
  undone?: boolean;
  /**
   * The person the line is named after was an admin of the server when it was written: kept with the line, so it
   * keeps its shield after they leave. Never on a roll from a sheet, which is named after its token.
   */
  admin?: boolean;
}

/** What on a sheet is rolled: a test of a skill or a stat, or a weapon's damage. */
export type SheetRollKind = 'SKILL' | 'STAT' | 'DAMAGE';

/**
 * How a campaign rolls and judges the tests rolled from a sheet's skills and stats. The formulas may roll dice and read
 * the sheet's stats, attributes and derived values, and $value, the value of the skill or stat rolled; a level's
 * condition also reads $roll (what the roll came to), $dice (its dice without what the formula added) and $target.
 * Every formula also reads $mod, the modifier the roller gave the roll (0 unless given).
 */
export interface TestRules {
  /** What is rolled for a skill, e.g. "d100". */
  skillRoll: string;
  /** What a skill's roll is judged against, e.g. "$value"; blank: nothing, the total is what it says. */
  skillTarget: string;
  /** What is rolled for a stat. */
  statRoll: string;
  /** What a stat's roll is judged against, e.g. "$value * 5"; blank: nothing. */
  statTarget: string;
  /** Whether a roll succeeds at most (rolled under) or at least (met or beaten) at its target. */
  compare: 'AT_MOST' | 'AT_LEAST';
  /** The results beyond a plain success or failure, the first whose condition holds being the result. */
  levels: TestLevel[];
  /** How hard a roll may be, chosen when it is rolled; the first is used unless another is chosen. */
  difficulties: TestDifficulty[];
}

/**
 * A result named beyond success and failure: a success, a failure, or (null) just a mark such as a natural 20. A level
 * without a name only decides the success. With a confirmation it is the result only when that roll succeeds, or
 * fails, as confirmedBy says; when it does not, the next levels are tried.
 */
export interface TestLevel {
  name: string;
  when: string;
  success: boolean | null;
  confirm?: TestCheck | null;
  confirmedBy?: 'SUCCESS' | 'FAILURE';
}

/** A roll of its own judged against a target as the test is: a level's confirmation, or a difficulty's first roll. */
export interface TestCheck {
  roll: string;
  target: string;
}

/**
 * How hard a roll is: the target it is judged against instead of the test's own (reading $target, the test's own;
 * blank: the test's own), and what must be rolled first for the test to be rolled at all.
 */
export interface TestDifficulty {
  name: string;
  target: string;
  first?: TestCheck | null;
}

/** The rules a campaign has until its GM chooses others, as the server has them. */
export const DEFAULT_TESTS: TestRules = {
  skillRoll: 'd100',
  skillTarget: '$value',
  statRoll: 'd100',
  statTarget: '$value * 5',
  compare: 'AT_MOST',
  levels: [],
  difficulties: [],
};
