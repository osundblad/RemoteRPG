package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * A campaign's planned sessions changed (planned, moved, cancelled, or a player can't make one): everybody in it hears
 * of it once the change has been committed, and their clients ask for the sessions again.
 */
public record ScheduleChanged(UUID sessionId) {
}
