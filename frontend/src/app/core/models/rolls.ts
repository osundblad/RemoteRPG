/** A rolled term: dice (sides above 0) with the faces that came up, or a plain number; value includes the sign. */
export interface RolledTerm {
  sign: number;
  count: number;
  sides: number;
  dice: number[];
  value: number;
}

/** A part of a roll, named by a word in the notation (e.g. "sb" in "1T6+1 sb: +T4"); the first is often unnamed. */
export interface RolledPart {
  label: string | null;
  terms: RolledTerm[];
  total: number;
}

/** The dice rolled for one PC in a roll for all PCs: its token and its name on the map. */
export interface PcRoll {
  tokenId: string;
  name: string;
  results: RollResult[];
}

/** One of the separate rolls written together, e.g. the d6+1 of "d20 d20 d6+1": its parts and its own total. */
export interface RollResult {
  parts: RolledPart[];
  total: number;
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
}
