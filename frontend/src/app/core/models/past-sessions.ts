import { Roll } from './rolls';

/**
 * A past session of the campaign, as the viewer sees it in Past sessions: what happened from {@link from} up to
 * {@link to} belongs to it (its log is asked for, and deleted, by these).
 */
export interface PastSession {
  /** ISO times. */
  from: string;
  to: string;
  /** What it is dated by: a planned session's start, or else the first roll or fight (ISO time). */
  start: string;
  /** Whether it was a planned session, with its {@link note} (null for none). */
  planned: boolean;
  note: string | null;
  /** When the first and last roll or fight the viewer may see happened (ISO times); null when nothing did. */
  firstAt: string | null;
  lastAt: string | null;
  rolls: number;
  fights: number;
  /** The recap of it the viewer may read; null for none. */
  recapId: string | null;
  /**
   * What the players have of when it was, which what is made of it for them is dated by (a recap's title): the planned
   * start, or else the first thing all players saw of it (ISO time); null when they saw nothing of it. For a player,
   * {@link start}.
   */
  playersStart: string | null;
}

/** A line of a fight's log in a past session; {@link gmOnly} lines come to the GM only. */
export interface PastFightLine {
  at: string;
  round: number;
  text: string;
  gmOnly: boolean;
}

/** A fight in a past session: the map it was on (null when the viewer may not see it now, or it is gone). */
export interface PastFight {
  id: string;
  mapName: string | null;
  /** Whether the players can see the map now: only then do exports name it. */
  mapShown: boolean;
  startedAt: string;
  /** Null when it was never known to end. */
  endedAt: string | null;
  lines: PastFightLine[];
}

/** A past session's log as the viewer may see it: rolls and fights, each the earliest first. */
export interface PastSessionLog {
  rolls: Roll[];
  fights: PastFight[];
}

/** A past session's log the GM deleted, put back by Undo with {@link deletedAt} for a while. */
export interface DeletedLog {
  deletedAt: string;
  rolls: number;
  fights: number;
}
