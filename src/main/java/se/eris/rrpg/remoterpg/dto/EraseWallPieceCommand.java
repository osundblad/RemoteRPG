package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: erase the stretch of a wall around (x, y), between the nearest crossings with other walls. */
public record EraseWallPieceCommand(UUID wallId, double x, double y) {
}
