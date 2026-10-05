package se.eris.rrpg.remoterpg.dto;

/** GM controlled rules of the whole campaign. Also the payload of the settings command. */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                              int doorThickness) {

    /** The default door thickness in world pixels when none is given. */
    public static final int DEFAULT_DOOR_THICKNESS = 16;

    /** Backwards-compatible form for callers that do not care about the door look. */
    public SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, DEFAULT_DOOR_THICKNESS);
    }
}
