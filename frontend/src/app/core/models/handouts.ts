/**
 * A picture and/or text the GM gives the players (a letter, a map scrap, a portrait), on no map. Players get only the
 * handouts revealed to them, without the GM text and without whom else they are for (both null for them).
 */
export interface Handout {
  id: string;
  /** What the players see as its heading, and the GM's name for it. */
  title: string;
  /** Markdown the players see. */
  playerText: string;
  /** Markdown for the GM only; null for players. */
  gmText: string | null;
  /** Its picture, one of the campaign's images; null for none. */
  imageId: string | null;
  /** Whether the players it is for can see it. */
  revealed: boolean;
  /** For every player, those who join later too; otherwise for {@link players}. */
  toAll: boolean;
  /** The players it is for when not {@link toAll}, by participant id; null for players. */
  players: string[] | null;
  /** When it was last revealed or opened for the players (ISO time); null when it never was. */
  shownAt: string | null;
  /**
   * For a recap of a past session: when that session started (ISO time), for players when they first saw something of
   * it, or else when the recap was shown to them; null (or missing) for another handout.
   */
  recapOf?: string | null;
  /** GM, for a recap: whether its text is posted in Discord when it is first shown to every player. */
  discordPost?: boolean;
}

/** GM: makes a new handout, hidden from the players, with the id the client chose (to open its editor at once). */
export interface AddHandoutCommand {
  id: string;
  title: string;
  /** Makes it a recap of the past session that started then (ISO time). */
  recapOf?: string;
  /** For a recap: post its text in Discord when it is first shown to every player. */
  discordPost?: boolean;
}

/** GM: sets everything of a handout but when it was shown. */
export interface UpdateHandoutCommand {
  handoutId: string;
  title: string;
  playerText: string;
  gmText: string;
  imageId: string | null;
  revealed: boolean;
  toAll: boolean;
  players: string[];
  /** For a recap: whether its text is posted in Discord when first shown to everybody; left out, it stays as it is. */
  discordPost?: boolean;
}
