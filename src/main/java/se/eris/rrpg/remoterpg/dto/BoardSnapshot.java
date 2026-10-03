package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Full board state used when joining or reconnecting. The GM gets every map; players only the revealed ones.
 * {@code joinCode} is only set for the GM.
 */
public record BoardSnapshot(UUID sessionId, String sessionName, String joinCode, SessionSettings settings,
                            List<MapBoardDto> maps, List<ParticipantDto> participants) {
}
