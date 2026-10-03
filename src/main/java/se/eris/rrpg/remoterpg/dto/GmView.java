package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Where the game master is looking: a map and the view onto it, shared with a player who asks to follow. */
public record GmView(UUID mapId, double centerX, double centerY, double scale) {
}
