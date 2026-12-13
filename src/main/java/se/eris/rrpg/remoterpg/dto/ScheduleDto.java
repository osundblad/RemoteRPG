package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;

/**
 * A campaign's planned sessions as one of its members sees them (on their row of the home page, or on the board).
 *
 * @param timeZone      the campaign's clock: the time zone of its session planned last; null when it has none yet
 * @param sessions      the sessions not over yet (and the cancelled ones not started yet), the earliest first
 * @param previousSlots the starts of its last sessions, the latest first (at most two; a moved one's start before it
 *                      moved), from which the next one is suggested a week (or the same gap) on
 * @param gm            whether the one asking may plan, move and cancel them
 * @param discord       GM: how the campaign's Discord channel stands (NONE, CONNECTED, STOPPED); null for a player
 * @param feed          the one asking's calendar feed, as far as the server knows; null when they have none yet
 * @param account       whether the one asking is in the campaign as a signed-in user, whose feed has all their
 *                      campaigns (a guest's has this one)
 * @param recap         the latest recap the one asking may read, until the next session after it was shown has ended
 *                      (or for {@code SessionSchedule.RECAP_SHOWN_FOR} at most); null for none
 */
public record ScheduleDto(String timeZone, List<PlannedSessionDto> sessions, List<Instant> previousSlots, boolean gm,
                          String discord, CalendarFeedStateDto feed, boolean account, HomeRecapDto recap) {
}
