package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: copies tokens from other maps of the campaign onto this one, the first at {@code (x, y)} and the others
 * side by side to its right.
 */
public record CopyTokensCommand(List<UUID> tokenIds, double x, double y) {
}
