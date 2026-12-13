package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/**
 * How someone's calendar feed stands, without its address.
 *
 * @param kind            ACCOUNT: a signed-in user's, with all their campaigns; GAME: a guest's, with one
 * @param googleCheckedAt when Google's calendar last fetched it; null when it never did
 * @param otherCheckedAt  when another calendar (Apple's, Outlook's) last fetched it; null when none did
 */
public record CalendarFeedStateDto(String kind, Instant googleCheckedAt, Instant otherCheckedAt) {
}
