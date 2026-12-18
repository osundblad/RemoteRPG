package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.domain.ClockKind;

/**
 * A clock: its name, how many segments it has and how many are filled, its kind, whether the players see it, whether
 * it is on the board, and whether the players may fill it. Players get only shown clocks, as they are.
 */
public record ClockDto(UUID id, String name, int segments, int filled, ClockKind kind, boolean shown, boolean pinned,
                       boolean playersFill) {

    public static @NonNull ClockDto from(Clock c) {
        return new ClockDto(c.getId(), c.getName(), c.getSegments(), c.getFilled(), c.getKind(), c.isShown(),
                c.isPinned(), c.isPlayersFill());
    }
}
