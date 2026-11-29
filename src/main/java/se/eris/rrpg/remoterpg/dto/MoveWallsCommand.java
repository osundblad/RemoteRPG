package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Walls already drawn moved together, each by {@code dx} and {@code dy} (board pixels). */
public record MoveWallsCommand(List<UUID> wallIds, double dx, double dy) {
}
