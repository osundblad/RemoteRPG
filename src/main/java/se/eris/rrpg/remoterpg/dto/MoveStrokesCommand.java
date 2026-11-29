package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Drawings already made moved together, each by {@code dx} and {@code dy} (board pixels). */
public record MoveStrokesCommand(List<UUID> strokeIds, double dx, double dy) {
}
