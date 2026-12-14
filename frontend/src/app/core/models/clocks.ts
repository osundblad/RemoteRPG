/** What a clock counts towards, which gives it its colour: a danger coming closer, or a goal getting nearer. */
export type ClockKind = 'DANGER' | 'PROGRESS';

/**
 * A clock of the campaign, on no map: a named circle of segments filled one at a time ("Guards alerted 3/6"). Players
 * get only the shown ones.
 */
export interface Clock {
  id: string;
  name: string;
  /** How many segments the circle is cut into, from 2 to 12. */
  segments: number;
  /** How many of them are filled, from 0 to {@link segments}. */
  filled: number;
  kind: ClockKind;
  /** Whether the players see it. */
  shown: boolean;
  /** Whether it is on the board (for the players only while it is shown too). */
  pinned: boolean;
  /** Whether the players may fill it too, while it is shown. */
  playersFill: boolean;
}

/** GM: makes a new clock, empty and off the board, with the id the client chose. */
export interface AddClockCommand {
  id: string;
  name: string;
  segments: number;
  kind: ClockKind;
  shown: boolean;
}

/** GM: changes what it gives of a clock; what it leaves out stays as it is. */
export interface UpdateClockCommand {
  clockId: string;
  name?: string;
  segments?: number;
  kind?: ClockKind;
  shown?: boolean;
  pinned?: boolean;
  playersFill?: boolean;
}

/**
 * A clock as filling it left it, with the Dice log line that tells of it and how many segments were filled before
 * the first change on that line (both null when nothing went in the log: a hidden clock, or no change).
 */
export interface ClockFilled {
  clock: Clock;
  line: string | null;
  from: number | null;
}
