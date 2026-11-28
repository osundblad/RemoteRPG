package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;

import java.util.List;
import java.util.UUID;

/**
 * How walls already drawn look from now on: each of {@code thickness}, {@code cap} and {@code color} is optional, and
 * what is left out stays as it is. {@code color} is {@code #rrggbb}, or empty for the default look of walls drawn
 * before colors existed (for undoing a change of color).
 */
public record StyleWallsCommand(List<UUID> wallIds, WallThickness thickness, WallCap cap, String color) {
}
