package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** GM only: every object on the map, from the one drawn on top down to the bottom one, as in the GM's object list. */
public record ReorderObjectsCommand(List<UUID> objectIds) {
}
