/** Where a campaign's initiative values come from: rolled by its formula, or typed. */
export type InitiativeValueFrom = 'ROLL' | 'TYPED';
/** Whether the values are decided once per fight or anew every round. */
export type InitiativeWhen = 'ONCE' | 'EVERY_ROUND';
/** Which values go first. */
export type InitiativeOrder = 'HIGHEST_FIRST' | 'LOWEST_FIRST';
/** Who goes first when the values and the tie-breakers are equal. */
export type InitiativeLastTie = 'AS_PLACED' | 'PCS_FIRST' | 'NPCS_FIRST' | 'ROLL_AGAIN';
/** Whether NPCs called the same but for their number share a value. */
export type InitiativeNpcsAlike = 'EACH' | 'BY_NAME';
/** What being surprised at the start of a fight does. */
export type InitiativeSurprise = 'NOTHING' | 'SKIP_FIRST_TURN' | 'OTHER_FORMULA';

/**
 * How the fights of a campaign decide who acts when. The formulas are expressions like the derived values', which may
 * roll dice (d20, 1T10, d(20)) and read the sheet's stats ($DEX), attributes and derived values that are numbers (by
 * name, spaces written as _).
 */
export interface InitiativeRules {
  value: InitiativeValueFrom;
  /** The value of a PC/NPC with a sheet. */
  formula: string;
  /** The value of one without a sheet, or whose sheet the formula fails for; empty: such a value is typed. */
  withoutSheet: string;
  when: InitiativeWhen;
  order: InitiativeOrder;
  /** Formulas that decide between equal values, the first first, a higher result going first (at most 3). */
  ties: string[];
  lastTie: InitiativeLastTie;
  npcsAlike: InitiativeNpcsAlike;
  /** The players roll, or type, their own PCs' values; otherwise the server rolls every one. */
  playersRoll: boolean;
  /** The NPCs' values are shown to the GM only; the players see their place in the order. */
  npcValuesGmOnly: boolean;
  surprise: InitiativeSurprise;
  /** The value of a surprised PC/NPC in the first round, with OTHER_FORMULA; null: the formula. */
  surprisedFormula: string | null;
  /** The next round starts by itself after the last turn of a round; otherwise the GM presses New round. */
  roundStartsItself: boolean;
}

/**
 * What a fight is doing: gathering the values (nobody's turn), running (somebody's turn), or between rounds (everybody
 * has had theirs).
 */
export type CombatStage = 'GATHERING' | 'RUNNING' | 'ROUND_OVER';

/**
 * One place in a fight's order: one PC/NPC, several sharing a value and a turn (Orc 1 to 5), or a free entry with a
 * label and no token, such as "Lair actions".
 */
export interface CombatEntry {
  id: string;
  /** Its PC/NPC tokens; none for a free entry. Players get only those they know of. */
  tokenIds: string[];
  /** A free entry's name; null for one of tokens, which go by their own. */
  label: string | null;
  /** The initiative value; null while there is none, or while it is kept from the players. */
  value: number | null;
  /** The entry has a value, which the GM keeps from the players. */
  valueHidden: boolean;
  /** Has had its turn this round. */
  acted: boolean;
  /** Was passed over this round: all of its PCs/NPCs were in a state that keeps them from acting, or surprised. */
  passed: boolean;
  /** Holds its action, to act later this round. */
  held: boolean;
  /** Was surprised as the fight started. */
  surprised: boolean;
  /** A free entry the players do not see. */
  hidden: boolean;
  /** Why the value could not be rolled; null when nothing went wrong. */
  problem: string | null;
}

/**
 * The fight on a map: what it is doing, whose turn it is ({@code current}, an entry's id; null while gathering and
 * between rounds, and for the players during a turn they may not know of: the GM's) and the entries in the order they
 * act. The round is the map's turn.
 */
export interface Combat {
  stage: CombatStage;
  current: string | null;
  entries: CombatEntry[];
}

/** An entry a fight starts with or that joins it: PC/NPC tokens, or a free entry's label (and value). */
export interface NewCombatEntry {
  tokenIds: string[];
  label?: string | null;
  value?: number | null;
  surprised?: boolean;
  hidden?: boolean;
}
