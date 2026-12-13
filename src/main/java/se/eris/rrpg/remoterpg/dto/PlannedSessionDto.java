package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A planned session as everybody in the campaign sees it.
 *
 * @param timeZone   the time zone it was planned in, the campaign's clock (an IANA name)
 * @param note       the GM's line for the players; null for none
 * @param movedFrom  its start before it was last moved; null when it never was
 * @param cancelled  whether it was cancelled (kept, marked so, until its start has passed)
 * @param sequence   grows whenever its time changes or it is cancelled: a downloaded copy with a smaller one is out of
 *                   date
 * @param changedAt  when it was planned, or its time last changed, or it was cancelled
 * @param absent     the names of the players who can't make it
 * @param absentYou  whether the one asking said they can't make it
 */
public record PlannedSessionDto(UUID id, Instant startsAt, int minutes, String timeZone, String note,
                                Instant movedFrom, boolean cancelled, int sequence, Instant changedAt,
                                List<String> absent, boolean absentYou) {
}
