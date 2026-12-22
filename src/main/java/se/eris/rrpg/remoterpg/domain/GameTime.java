package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.With;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * A campaign's in-game time: whether the GM keeps it, what it is now, whether the players see it, and how long a round
 * of a fight, a turn outside fights and each rest take, which move it on by themselves. Kept as JSON in a column of its
 * own ({@code game_session.game_time}), apart from the campaign's rules, as a map's turn is apart from its options: it
 * changes with play, and a save of the settings must not put back a time that moved meanwhile. Calendars (week days,
 * months) belong here too, later.
 *
 * <p>The time is counted in seconds from Day 1 at 00:00, so Day 3 at 14:20 is {@code 2 * DAY + 14 * 3600 + 20 * 60}.
 *
 * @param kept        the GM keeps in-game time (default false): it shows and moves only then
 * @param now         the time now, in seconds from Day 1 at 00:00; null until the GM first keeps it, from then on
 *                    the time, also while it is not kept
 * @param playersSee  the players see the time, and hear when it jumps (default true)
 * @param roundSeconds how long a round of a fight takes, in seconds (default {@link #DEFAULT_ROUND_SECONDS})
 * @param turnMinutes  how long a turn outside fights takes, in minutes; null when turns do not move the time
 * @param restMinutes  how long each of the campaign's rests takes, in minutes, by the rest's name; a rest without one
 *                     does not move the time
 * @param waiting      how many seconds the rounds and turns on each map hidden from the players took, by the map's id:
 *                     they pass when the map is shown, so that a time the players see does not tell them of it before
 *                     (below zero when more rounds were taken back than had begun since it was hidden). The server's
 *                     alone: it goes neither to a client nor in an archive (see {@link #withoutWaiting})
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record GameTime(Boolean kept, Long now, Boolean playersSee, Integer roundSeconds, Integer turnMinutes,
                       Map<String, Integer> restMinutes,
                       @JsonInclude(JsonInclude.Include.NON_EMPTY) Map<UUID, Long> waiting) {

    /** Seconds in a day. */
    public static final long DAY = 86_400;
    /** Seconds in an hour. */
    public static final long HOUR = 3_600;
    /** A round of ten seconds, when the campaign says nothing. */
    public static final int DEFAULT_ROUND_SECONDS = 10;
    /** The time of a campaign that has said nothing about it: not kept. */
    public static final GameTime DEFAULT = new GameTime(null, null, null, null, null, null, null);

    public GameTime {
        kept = Boolean.TRUE.equals(kept);
        playersSee = playersSee == null || playersSee;
        roundSeconds = roundSeconds == null ? DEFAULT_ROUND_SECONDS : roundSeconds;
        restMinutes = restMinutes == null ? Map.of() : Map.copyOf(restMinutes);
        waiting = waiting == null ? Map.of() : Map.copyOf(waiting);
    }

    /** The time with {@code seconds} waiting for the map to be shown; 0 for none. */
    public GameTime withWaiting(UUID mapId, long seconds) {
        Map<UUID, Long> changed = new HashMap<>(waiting);
        if (seconds == 0) {
            changed.remove(mapId);
        } else {
            changed.put(mapId, seconds);
        }
        return withWaiting(changed);
    }

    /** The time as it leaves the server: without what waits for maps hidden from the players. */
    public GameTime withoutWaiting() {
        return withWaiting(Map.of());
    }

    /** Whether the time is kept and has a value: it shows, moves on, and lights burn down. */
    public boolean running() {
        return kept && now != null;
    }

    /** How long the rest of that name (ignoring case) takes, in seconds; 0 when it has no length. */
    public long restSeconds(@Nullable String rest) {
        if (rest == null) {
            return 0;
        }
        String wanted = rest.strip().toLowerCase(Locale.ROOT);
        return restMinutes.entrySet().stream()
                .filter(e -> e.getKey().strip().toLowerCase(Locale.ROOT).equals(wanted))
                .mapToLong(e -> e.getValue() * 60L).findFirst().orElse(0);
    }

    /** How long a turn outside fights takes, in seconds; 0 when turns do not move the time. */
    public long turnSeconds() {
        return turnMinutes == null ? 0 : turnMinutes * 60L;
    }

    /** The time as the players get it: without what it is now while they may not see it. */
    public GameTime forPlayers() {
        return playersSee ? this : withNow(null);
    }

    /** A time as the board and the Dice log show it: "Day 3 · 14:20". */
    public static @NonNull String text(long seconds) {
        long day = Math.floorDiv(seconds, DAY) + 1;
        long ofDay = Math.floorMod(seconds, DAY);
        return "Day %d · %02d:%02d".formatted(day, ofDay / HOUR, ofDay % HOUR / 60);
    }
}
