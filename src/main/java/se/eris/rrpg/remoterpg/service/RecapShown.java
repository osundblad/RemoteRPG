package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * A recap was shown to every player for the first time, and its text is to be posted in the campaign's Discord channel:
 * its title and its player text (Markdown). Posted once the change has been committed.
 */
public record RecapShown(UUID sessionId, String title, String text) {
}
