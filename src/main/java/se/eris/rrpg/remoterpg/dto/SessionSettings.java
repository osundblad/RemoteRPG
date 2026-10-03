package se.eris.rrpg.remoterpg.dto;

/** GM controlled rules of a game session. Also the payload of the settings command. */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                              boolean fogEnabled, boolean autoRecalculateFog) {
}
