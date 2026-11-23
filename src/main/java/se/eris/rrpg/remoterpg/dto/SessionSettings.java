package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import se.eris.rrpg.remoterpg.domain.TokenSnap;

/**
 * GM controlled rules of the whole campaign. Also the payload of the settings command.
 *
 * @param tokenSnap where tokens may be put down, for everyone: anywhere, on half squares or in the middle of squares
 */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                              int doorThickness, TokenSnap tokenSnap) {

    /** The default door thickness in world pixels when none is given. */
    public static final int DEFAULT_DOOR_THICKNESS = 16;

    /**
     * A client (or an older message) that omits the door thickness gets the default rather than a zero, and one that
     * omits the token snap places tokens freely.
     */
    public SessionSettings {
        if (doorThickness <= 0) {
            doorThickness = DEFAULT_DOOR_THICKNESS;
        }
        if (tokenSnap == null) {
            tokenSnap = TokenSnap.FREE;
        }
    }

    /**
     * Deserialisation entry point: a message that leaves out the door thickness or the token snap (an older client) is
     * accepted and falls back to the defaults, instead of being rejected for a missing value.
     */
    @JsonCreator
    public static SessionSettings of(@JsonProperty("playersMoveAnyPc") boolean playersMoveAnyPc,
                                     @JsonProperty("playersAddTokens") boolean playersAddTokens,
                                     @JsonProperty("playersDraw") boolean playersDraw,
                                     @JsonProperty("doorThickness") Integer doorThickness,
                                     @JsonProperty("tokenSnap") TokenSnap tokenSnap) {
        return new SessionSettings(playersMoveAnyPc, playersAddTokens, playersDraw,
                doorThickness == null ? DEFAULT_DOOR_THICKNESS : doorThickness, tokenSnap);
    }

    /** Backwards-compatible form for callers that do not care about the door look or the token snap. */
    public SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, DEFAULT_DOOR_THICKNESS, TokenSnap.FREE);
    }
}
