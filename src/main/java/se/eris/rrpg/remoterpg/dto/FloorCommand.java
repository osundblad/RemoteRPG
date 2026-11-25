package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: lays a floor, or changes one ({@code id}: the new floor's, made by the client, or the changed one's). The rest
 * is as in {@link FloorDto}.
 */
public record FloorCommand(UUID id, String name, List<Double> points, UUID imageId, double tileSquares,
                           double rotation, double offsetX, double offsetY, double softEdge, double opacity) {
}
