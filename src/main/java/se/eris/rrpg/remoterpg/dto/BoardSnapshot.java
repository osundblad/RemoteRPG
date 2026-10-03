package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Full board state used when joining or reconnecting, already filtered for the requester: players do not get
 * hidden NPC tokens, unexplored drawings or the walls. {@code joinCode} is only set for the GM.
 */
public record BoardSnapshot(UUID sessionId, String sessionName, String joinCode, UUID mapImageId,
                            SessionSettings settings, List<TokenDto> tokens, List<StrokeDto> strokes,
                            List<WallDto> walls, FogDto fog, List<ParticipantDto> participants) {
}
