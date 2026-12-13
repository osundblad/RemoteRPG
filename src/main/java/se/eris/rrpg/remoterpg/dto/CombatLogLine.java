package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

/**
 * A line of a fight's log, such as "Round 2", "Orc 1's turn" or "Stunned is over: Orc 2": when, in which round, and
 * what. {@code gmOnly} is never sent: a line about what the players may not know (a hidden NPC, or turns left the GM
 * keeps) goes to the GM only. {@code at} is to the microsecond, as the database keeps it.
 */
public record CombatLogLine(Instant at, int round, String text, @JsonIgnore boolean gmOnly) {

    public CombatLogLine {
        at = at == null ? null : at.truncatedTo(ChronoUnit.MICROS);
    }
}
