package se.eris.rrpg.remoterpg.dto;

/**
 * How walls treat the tokens the players drag on a map: whether walls, closed doors and windows stop them
 * ({@code wallsStopTokens}), and whether a token dragged past a wall goes round the walls the player knows of
 * ({@code wallsRouteTokens}). Null leaves that one as it is; at least one is given.
 */
public record MapWallsStopCommand(Boolean wallsStopTokens, Boolean wallsRouteTokens) {
}
