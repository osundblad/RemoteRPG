package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** Full board state used when joining or reconnecting. {@code joinCode} is only set for the GM. */
public record BoardSnapshot(UUID sessionId, String sessionName, String joinCode, UUID mapImageId,
                            boolean playersMoveAnyPc, List<TokenDto> tokens, List<StrokeDto> strokes,
                            List<ParticipantDto> participants) {
}
