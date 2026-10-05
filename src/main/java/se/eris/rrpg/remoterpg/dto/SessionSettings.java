package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;

/** GM controlled rules of the whole campaign. Also the payload of the settings command. */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                              int doorThickness) {

    /** The default door thickness in world pixels when none is given. */
    public static final int DEFAULT_DOOR_THICKNESS = 16;

    /** A client (or an older message) that omits the door thickness gets the default rather than a zero. */
    public SessionSettings {
        if (doorThickness <= 0) {
            doorThickness = DEFAULT_DOOR_THICKNESS;
        }
    }

    /**
     * Deserialisation entry point: a message that leaves out the door thickness (an older client) is accepted and
     * falls back to the default, instead of being rejected for a missing number.
     */
    @JsonCreator
    public static SessionSettings of(@JsonProperty("playersMoveAnyPc") boolean playersMoveAnyPc,
                                     @JsonProperty("playersAddTokens") boolean playersAddTokens,
                                     @JsonProperty("playersDraw") boolean playersDraw,
                                     @JsonProperty("doorThickness") Integer doorThickness) {
        return new SessionSettings(playersMoveAnyPc, playersAddTokens, playersDraw,
                doorThickness == null ? DEFAULT_DOOR_THICKNESS : doorThickness);
    }

    /** Backwards-compatible form for callers that do not care about the door look. */
    public SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, DEFAULT_DOOR_THICKNESS);
    }
}
