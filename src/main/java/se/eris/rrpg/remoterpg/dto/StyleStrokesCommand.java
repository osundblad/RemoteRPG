package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** How drawings already made look from now on: {@code color} and {@code width} are optional, left out as they are. */
public record StyleStrokesCommand(List<UUID> strokeIds, String color, Double width) {
}
