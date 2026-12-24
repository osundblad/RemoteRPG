package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.StairsWay;

import java.util.UUID;

/**
 * Takes the token up or down the stairs it stands on. Where it arrives is the server's to find: a player is told only
 * that the stairs work. The server keeps where it stood under {@code undoId} (null: does not), to put it back.
 */
public record TakeStairsCommand(UUID tokenId, UUID objectId, StairsWay way, @Nullable UUID undoId) {
}
