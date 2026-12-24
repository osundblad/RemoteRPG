package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.StairsWay;

import java.util.UUID;

/**
 * That a token which moved took stairs: which way, and which participant took it. {@code backHiddenId} is for the GM
 * alone: the stairs it arrived on, when the players do not see them and so cannot go back.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record StairsTakenDto(StairsWay way, UUID byParticipantId, @Nullable UUID backHiddenId) {

    /** As the players get it. */
    public @NonNull StairsTakenDto forPlayers() {
        return new StairsTakenDto(way, byParticipantId, null);
    }
}
