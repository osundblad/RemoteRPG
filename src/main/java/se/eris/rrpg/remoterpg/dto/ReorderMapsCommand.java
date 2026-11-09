package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** GM only: every map of the campaign, in the order of the tabs from left to right. */
public record ReorderMapsCommand(List<UUID> mapIds) {
}
