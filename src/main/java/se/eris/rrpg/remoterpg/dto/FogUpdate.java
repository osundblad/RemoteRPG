package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.List;
import java.util.UUID;

/**
 * New fog state plus what changed for the players: tokens, drawings, walls (including doors), objects and floors that just
 * became visible or hidden. A revealed wall may also replace one the players already have, with a new look.
 * {@code fog} is null when fog of war was switched off.
 */
public record FogUpdate(FogDto fog, List<TokenDto> revealedTokens, List<UUID> hiddenTokenIds,
                        List<StrokeDto> revealedStrokes, List<UUID> hiddenStrokeIds,
                        List<WallDto> revealedWalls, List<UUID> hiddenWallIds,
                        List<MapObjectDto> revealedObjects, List<UUID> hiddenObjectIds,
                        List<FloorDto> revealedFloors, List<UUID> hiddenFloorIds) {

    public static @NonNull FogUpdate stateOnly(FogDto fog) {
        return new FogUpdate(fog, List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(), List.of());
    }
}
