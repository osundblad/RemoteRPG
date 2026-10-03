package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * New fog state plus what changed for the players: tokens, drawings and doors that just became visible or hidden.
 * {@code fog} is null when fog of war was switched off.
 */
public record FogUpdate(FogDto fog, List<TokenDto> revealedTokens, List<UUID> hiddenTokenIds,
                        List<StrokeDto> revealedStrokes, List<UUID> hiddenStrokeIds,
                        List<WallDto> revealedDoors, List<UUID> hiddenDoorIds) {

    public static FogUpdate stateOnly(FogDto fog) {
        return new FogUpdate(fog, List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
    }
}
