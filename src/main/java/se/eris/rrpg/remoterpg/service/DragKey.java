package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * A participant's drag of a token, object or note: what the drags under way are kept by, while they are relayed,
 * paced and put right.
 */
public record DragKey(UUID participantId, UUID itemId) {
}
