package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.Presence;

import java.util.UUID;

/**
 * Who is present in the campaigns, as the clients' heartbeats tell (kept by {@code ws.PresenceService}, which
 * announces the changes): what the services read of it, and forget once a participant or a campaign is gone.
 */
public interface PresenceTracker {

    /** The participant's presence now. */
    Presence presenceOf(UUID sessionId, UUID participantId);

    /** Forgets the participant (e.g. when the GM removes them), without announcing a disconnect. */
    void remove(UUID sessionId, UUID participantId);

    /** Forgets every participant of a campaign that was deleted. */
    void removeSession(UUID sessionId);
}
