package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/**
 * Someone's calendar feed, with its address: for them alone.
 *
 * @param path            the feed's address on this server (with the secret in it), which the client puts after the
 *                        server's own
 * @param kind            ACCOUNT: a signed-in user's, with all their campaigns; GAME: a guest's, with one
 * @param googleCheckedAt when Google's calendar last fetched it; null when it never did
 * @param otherCheckedAt  when another calendar last fetched it; null when none did
 */
public record CalendarFeedDto(String path, String kind, Instant googleCheckedAt, Instant otherCheckedAt) {
}
