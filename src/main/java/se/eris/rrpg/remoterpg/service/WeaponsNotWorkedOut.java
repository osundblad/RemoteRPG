package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * Published (and delivered after the transaction commits) when a new token got weapons whose derived values could not
 * be worked out in time, so that the campaign's sheets are worked out once more and the token gets them as they are.
 */
public record WeaponsNotWorkedOut(UUID sessionId) {
}
