/** What the campaign posts in its Discord channel, besides the session's start, which the GM posts with a button. */
export interface DiscordOptions {
  /** A handout the GM opens for all the players. */
  handouts: boolean;
  /** In a fight, a player whose PC's turn it is while they are away from the board. */
  turnPings: boolean;
  /** When a planned session is called to mind before it starts. */
  reminders: SessionReminders;
}

/** When the campaign's Discord channel calls a planned session to mind. */
export type SessionReminders = 'DAY_BEFORE' | 'TWO_HOURS' | 'BOTH' | 'NONE';

/** GM: the campaign's Discord channel, as the server tells it: never the webhook's link, which stays there. */
export interface DiscordSettings {
  /** Whether this server posts to Discord at all; when not, the rest says nothing. */
  available: boolean;
  connected: boolean;
  /** The webhook's name in Discord, which tells the GM which one it is; null when none is connected. */
  webhookName: string | null;
  /** Whether it posts in a thread of its channel. */
  inThread: boolean;
  connectedAt: string | null;
  lastPostedAt: string | null;
  lastFailedAt: string | null;
  /** Why the last message that failed did. */
  lastFailure: string | null;
  /** When Discord said the webhook was deleted: nothing is posted until one is connected again. */
  stoppedAt: string | null;
  options: DiscordOptions;
  /** The players who sign in with Discord, whom messages mention. */
  mentioned: string[];
  /** The other players, whose names are written instead. */
  written: string[];
}

/** How a message the GM posted went, with the channel after it. */
export interface DiscordPostResult {
  posted: boolean;
  /** Why not; null when it was posted. */
  why: string | null;
  settings: DiscordSettings;
}
