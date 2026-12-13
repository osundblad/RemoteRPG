/** What the safety card asks the table for: to skip what is happening, to pause, or to take back what just happened. */
export type SafetyCardKind = 'SKIP' | 'PAUSE' | 'REWIND';

/**
 * A safety card someone played: what it asks for, and its id for the GM's Got it. Nothing the server sends says who
 * played it.
 */
export interface SafetyCard {
  id: string;
  kind: SafetyCardKind;
}

/** Who in the campaign said they are away, and whose hands are up, the first raised first: participant ids. */
export interface TableSignals {
  away: string[];
  hands: string[];
}

/** Nobody away, no hands up. */
export const NO_SIGNALS: TableSignals = { away: [], hands: [] };

/**
 * How the safety cards change on this screen, as the board tells: those open when the board is loaded (each a GM got
 * meanwhile gone), one played or played again, one a GM got; or none, the campaign left.
 */
export type SafetyCardChange =
  | { type: 'loaded'; cards: SafetyCard[] }
  | { type: 'played' | 'got'; card: SafetyCard }
  | { type: 'reset' };
