package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: copies tokens from other maps of the campaign onto this one. Each goes to its own place in
 * {@code positions}, in the order of {@code tokenIds} (the client puts PCs and NPCs in their placement areas); without
 * them, the first goes to {@code (x, y)} and the others side by side to its right.
 */
public record CopyTokensCommand(List<UUID> tokenIds, double x, double y, List<SpotDto> positions) {

    public CopyTokensCommand(List<UUID> tokenIds, double x, double y) {
        this(tokenIds, x, y, null);
    }
}
