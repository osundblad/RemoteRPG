package se.eris.rrpg.remoterpg.dto;

public enum EventType {
    TOKEN_ADDED,
    TOKEN_MOVED,
    TOKEN_UPDATED,
    TOKEN_REMOVED,
    STROKE_ADDED,
    STROKE_ERASED,
    /** A drawing was erased in part: what is left of it takes its place. */
    STROKE_SPLIT,
    /** A drawing changed: moved, turned, or another color or width. */
    STROKE_UPDATED,
    STROKES_CLEARED,
    PLAYER_STROKES_CLEARED,
    WALL_ADDED,
    WALL_UPDATED,
    WALL_REMOVED,
    NOTE_ADDED,
    NOTE_MOVED,
    NOTE_UPDATED,
    NOTE_REMOVED,
    OBJECT_ADDED,
    OBJECT_MOVED,
    OBJECT_UPDATED,
    OBJECT_REMOVED,
    FLOOR_ADDED,
    FLOOR_UPDATED,
    FLOOR_REMOVED,
    FOG_UPDATED,
    /** Where the lights of a dark map shine changed; GMs and players get their own (see LightService). */
    GLOWS_UPDATED,
    MAP_ADDED,
    /** A GM imported a map file: GMs load the board again, as the map comes with all that is on it. */
    MAP_IMPORTED,
    MAP_UPDATED,
    MAP_REMOVED,
    SETTINGS_CHANGED,
    SESSION_RENAMED,
    STATES_CHANGED,
    HIT_POINTS_CHANGED,
    STATS_CHANGED,
    /** The campaign's resources and rests were saved. */
    RESOURCES_CHANGED,
    SKILLS_CHANGED,
    GEAR_CHANGED,
    /** How the campaign's character sheets are laid out changed. */
    SHEET_LAYOUT_CHANGED,
    SHEET_CHANGED,
    PARTICIPANT_JOINED,
    PARTICIPANT_CONNECTED,
    PARTICIPANT_DISCONNECTED,
    PARTICIPANT_REMOVED,
    /** Somebody left the campaign themselves: tells the GMs, after the event that removed them. */
    PARTICIPANT_LEFT,
    /** A participant's role, or whether they own the campaign, changed; or a GM added them. */
    PARTICIPANT_UPDATED,
    /** The campaign is offered to a GM, or no longer: only its owner and that GM get it, privately. */
    OWNER_OFFER,
    /** Who said they are away, and whose hands are up, changed: it comes whole. */
    SIGNALS_CHANGED,
    /** Somebody played the safety card (or played it again); never says who, never stored. */
    SAFETY_CARD,
    /** A GM got a safety card. */
    SAFETY_CARD_DONE,
    GM_VIEW_REQUEST,
    GM_VIEW,
    PING,
    /** Somebody measures with the ruler, or a measure is taken away; never stored. */
    MEASURED,
    /** Somebody places an area template, or one is taken away; never stored. */
    TEMPLATE_PLACED,
    ROLLED,
    /** The fight on a map changed: it comes whole, or null once it is over. */
    COMBAT_UPDATED,
    /** Lines added to the log of the fight on a map. */
    COMBAT_LOGGED,
    /** States set for a number of turns ran out on tokens of a map. */
    STATES_ENDED,
    /** A handout was made or changed (players: one they may read now, or newly). */
    HANDOUT_UPDATED,
    /** The GM opened a handout on the screens of the players it is for. */
    HANDOUT_OPENED,
    /** A handout was deleted (players: or is no longer one they may read). */
    HANDOUT_REMOVED,
    /** A clock was made or changed (players: a shown one). */
    CLOCK_UPDATED,
    /** A clock was deleted (players: or hidden from them). */
    CLOCK_REMOVED,
    /** Lights tokens carried burnt out as the in-game time moved on (players: their PCs' on maps they know). */
    LIGHTS_OUT,
    /** GM: the campaign's Discord channel was connected, disconnected or changed, or stopped taking messages. */
    DISCORD_CHANGED,
    /** The campaign's planned sessions changed: everybody's client asks for them again. */
    SCHEDULE_CHANGED,
    /** GM: the campaign has not been saved for a while, as the database is away (say), or it is again. */
    SAVING_CHANGED,
    /** Rolls or fights of the campaign's logs were deleted or put back: everybody's client asks for them again. */
    LOGS_CHANGED,
    /** Something on a travel map changed: its land, what is explored, its sites, the party (players: what they know of it). */
    TRAVEL_CHANGED
}
