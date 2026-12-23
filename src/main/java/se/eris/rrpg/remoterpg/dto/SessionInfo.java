package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/**
 * Who the caller is in a campaign: their participant, the role they act in, and whether they own the campaign (see
 * AccessControl.md). {@code joinCode} is only set for the GM. {@code asPlayer}: a GM who entered as a player, and so
 * acts as one. {@code rejoinKey} is the caller's own secret for coming back as the same participant, to keep private;
 * it is only known when it was just made (creating or joining a campaign as somebody new) or the caller came back
 * with it, and null otherwise: the server keeps only its hash. {@code imageId} is the campaign's picture (null: none),
 * for its row on the home page; {@code gmName} is the name of its game master there (the owner's participant when
 * they are a GM of it, else the first GM), only filled in the list of the caller's campaigns and null elsewhere.
 * {@code mayDelete}: in that list too (false elsewhere), whether the caller may delete the campaign and download it from
 * there, also when they entered it as a player (see AccessControl.md).
 */
public record SessionInfo(UUID sessionId, String sessionName, String joinCode, UUID participantId,
                          String displayName, Role role, String rejoinKey, boolean owner, boolean asPlayer,
                          UUID imageId, String gmName, boolean mayDelete) {

    /** The same, naming the campaign's game master. */
    public @NonNull SessionInfo withGmName(String name) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, name, mayDelete);
    }

    /** The same, saying whether the caller may delete the campaign. */
    public @NonNull SessionInfo withMayDelete(boolean may) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, gmName, may);
    }
}
