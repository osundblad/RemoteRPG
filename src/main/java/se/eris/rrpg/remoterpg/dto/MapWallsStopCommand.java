package se.eris.rrpg.remoterpg.dto;

/** Whether walls, closed doors and windows stop the tokens the players drag across them on a map. */
public record MapWallsStopCommand(Boolean wallsStopTokens) {
}
