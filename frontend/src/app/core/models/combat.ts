/** Where a campaign's initiative values come from: rolled by its formula, typed, or drawn from a deck of cards. */
export type InitiativeValueFrom = 'ROLL' | 'TYPED' | 'CARDS';
/**
 * The deck initiative cards are drawn from: ten cards numbered 1 to 10 (Dragonbane, the Year Zero Engine), or 52
 * playing cards and two Jokers (Savage Worlds: by rank, the ace highest, then spades, hearts, diamonds, clubs; a Joker
 * beats them all).
 */
export type InitiativeDeck = 'ONE_TO_TEN' | 'PLAYING_CARDS';
/** When the cards dealt go back into the deck: before every round's deal, after a round a Joker was dealt in, or only once it has run out. */
export type InitiativeShuffle = 'EVERY_ROUND' | 'AFTER_JOKER' | 'WHEN_OUT';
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
  /** The deck, when the values are drawn (CARDS). */
  deck: InitiativeDeck;
  /** When the cards dealt are shuffled back into the deck. */
  shuffle: InitiativeShuffle;
  /** How many cards a PC/NPC draws, keeping the best, by its sheet (Lightning Fast, Level Headed); '1' by default. */
  cardsDrawn: string;
  /** How many turns a PC/NPC has a round, by its sheet, each with a value of its own (Ferocity, Speed); '1' by default. */
  turns: string;
  /** On its turn an entry may wait: it swaps values with one still to act after it, which then has the turn. */
  swap: boolean;
  /** An entry may keep its card for the next round rather than draw (Dragonbane's Veteran), when cards are drawn every round. */
  keepCard: boolean;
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
  /** The card it holds, when the values are drawn: 1 to 10, or 1 to 54 of playing cards (see cardName); else null. */
  card: number | null;
  /** The entry this is an extra turn of (a PC/NPC with more than one turn a round); null for its own. */
  extraOf: string | null;
  /** Has waited this round: swapped its value with one still to act. */
  waited: boolean;
  /** Keeps its card for the next round rather than drawing one. */
  keepCard: boolean;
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
  /** The cards still in the deck, for the GM, when the values are drawn; else null. */
  cardsLeft: number | null;
}

/** A line of a fight's log ("Round 2", "Orc 1's turn", "Stunned is over: Orc 2"): when, in which round, and what. */
export interface CombatLogLine {
  /** When, as an ISO timestamp. */
  at: string;
  round: number;
  text: string;
}

/** A state set for a number of turns that ran out on a token. */
export interface StateEnded {
  tokenId: string;
  stateId: string;
}

/** An entry a fight starts with or that joins it: PC/NPC tokens, or a free entry's label (and value). */
export interface NewCombatEntry {
  tokenIds: string[];
  label?: string | null;
  value?: number | null;
  surprised?: boolean;
  hidden?: boolean;
}
