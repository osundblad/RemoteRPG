package se.eris.rrpg.remoterpg.dto;

/**
 * Turns the PC/NPC states on a map on or off, and whether the turns they have left are shown to the GM only. Either
 * may be null to leave it as it is.
 */
public record StatesCommand(Boolean enabled, Boolean turnsGmOnly) {
}
