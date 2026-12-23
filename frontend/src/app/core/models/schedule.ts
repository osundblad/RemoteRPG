/** A planned session, as everybody in the campaign sees it. */
export interface PlannedSession {
  id: string;
  /** When it starts, an ISO instant. */
  startsAt: string;
  minutes: number;
  /** The clock it was planned in (an IANA name such as Europe/Stockholm). */
  timeZone: string;
  /** The GM's line for the players. */
  note: string | null;
  /** Its start before it was last moved. */
  movedFrom: string | null;
  /** Kept, marked so, until its start has passed. */
  canceled: boolean;
  /** Grows when its time changes or it is canceled: a downloaded copy with a smaller one is out of date. */
  sequence: number;
  /** When it was planned, or its time last changed, or it was canceled. */
  changedAt: string;
  /** The names of the players who can't make it. */
  absent: string[];
  /** Whether the one asking said they can't make it. */
  absentYou: boolean;
}

/** How someone's calendar feed stands, without its address. */
export interface CalendarFeedState {
  /** ACCOUNT: a signed-in user's, with all their games; GAME: a guest's, with one. */
  kind: 'ACCOUNT' | 'GAME';
  /** When Google's calendar last fetched it. */
  googleCheckedAt: string | null;
  /** When another calendar (Apple's, Outlook's) last fetched it. */
  otherCheckedAt: string | null;
}

/** Someone's calendar feed with its address, for them alone. */
export interface CalendarFeed extends CalendarFeedState {
  /** The address on this server, with its secret: put after the server's own. */
  path: string;
}

/** How the campaign's Discord channel stands, for its GMs. */
export type ScheduleChannel = 'NONE' | 'CONNECTED' | 'STOPPED';

/** A campaign's planned sessions as one of its members sees them. */
export interface Schedule {
  /** The campaign's clock: the time zone of its session planned last; null when it has none yet. */
  timeZone: string | null;
  /** The sessions not over yet (and the canceled ones not started yet), the earliest first. */
  sessions: PlannedSession[];
  /** The starts of its last sessions, the latest first, from which the next is suggested. */
  previousSlots: string[];
  /** Whether the one asking may plan, move and cancel them. */
  gm: boolean;
  /** GM: how the campaign's Discord channel stands; null for a player. */
  discord: ScheduleChannel | null;
  /** The one asking's calendar feed; null when they have none yet. */
  feed: CalendarFeedState | null;
  /** Whether the one asking is in it as a signed-in user, whose feed has all their games (a guest's has this one). */
  account: boolean;
  /** The latest recap the one asking may read, until the next session after it has ended; null (or missing) for none. */
  recap?: HomeRecap | null;
}

/** A recap linked to on the home page: its title and text (Markdown), and whether it has a picture (seen in the game). */
export interface HomeRecap {
  id: string;
  title: string;
  text: string;
  /**
   * When the session it tells of started (ISO time), for a player when the players first saw something of it, or else
   * when the recap was shown to them.
   */
  recapOf: string;
  /** When it was shown to the players (ISO time). */
  shownAt: string;
  picture: boolean;
}

/** One of the home page's games' planned sessions, by the participant the browser or user is in it. */
export interface LoginSchedule {
  participantId: string;
  schedule: Schedule;
}

/** GM: a session to plan, or the new time of one planned. */
export interface PlanSessionRequest {
  startsAt: string;
  minutes: number;
  timeZone: string;
  note: string;
  /** Whether to post it in the campaign's Discord channel. */
  post: boolean;
}

/** What came of a GM's change to the planned sessions. */
export interface ScheduleChange {
  schedule: Schedule;
  /** Whether it was posted in Discord; null when that was not asked for. */
  posted: boolean | null;
  /** Why it was not posted. */
  why: string | null;
}
