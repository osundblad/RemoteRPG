package se.eris.rrpg.remoterpg.dto;

/** GM controlled rules of the whole campaign. Also the payload of the settings command. */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw) {
}
