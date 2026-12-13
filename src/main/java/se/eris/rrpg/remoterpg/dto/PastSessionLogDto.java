package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A past session's log as the viewer may see it: its rolls and its fights, each the earliest first. The GM gets the
 * hidden rolls (marked so) and the lines only the GM may know (marked {@code gmOnly}); a player the rolls everybody saw
 * and their own hidden ones, and the lines the players got.
 */
public record PastSessionLogDto(List<RollDto> rolls, List<Fight> fights) {

    /**
     * A fight: {@code mapName} is the map it was on, null when the viewer may not see the map now (or it is gone);
     * {@code mapShown} is whether the players can see it now. {@code endedAt} is null when it was never known to end.
     */
    public record Fight(UUID id, String mapName, boolean mapShown, Instant startedAt, Instant endedAt,
                        List<Line> lines) {
    }

    /** A line of a fight's log: when, in which round, what, and whether only the GM may know it. */
    public record Line(Instant at, int round, String text, boolean gmOnly) {
    }
}
