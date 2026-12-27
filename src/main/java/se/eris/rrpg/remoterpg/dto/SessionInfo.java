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
 * {@code mayRename}: in that list too (false elsewhere), whether the caller may rename the campaign from there: any GM of
 * it; {@code mayDelete}, there too, whether they may download it, and delete it while their account is approved, also
 * when they entered it as a player (see AccessControl.md); {@code mayLeave}, whether they may leave it, and
 * {@code mayArchive}, whether they may move it out of the way there: anyone in a place of their own.
 * {@code archived}: whether they did, which nobody else is told. {@code offered}, in that list too: whether the campaign's
 * owner offers it to the caller, who is signed in as themselves and has not answered yet.
 * {@code ownerless}, in that list too: whether nobody owns the campaign where people sign in, so that an admin of the
 * server can make one of those in it its owner.
 */
public record SessionInfo(UUID sessionId, String sessionName, String joinCode, UUID participantId,
                          String displayName, Role role, String rejoinKey, boolean owner, boolean asPlayer,
                          UUID imageId, String gmName, boolean mayRename, boolean mayDelete,
                          boolean mayLeave, boolean mayArchive, boolean archived, boolean offered,
                          boolean ownerless) {

    /** The same, for a participant called {@code name}. */
    public @NonNull SessionInfo withDisplayName(String name) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, name, role, rejoinKey, owner,
                asPlayer, imageId, gmName, mayRename, mayDelete, mayLeave, mayArchive, archived, offered,
                ownerless);
    }

    /** The same, naming the campaign's game master. */
    public @NonNull SessionInfo withGmName(String name) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, name, mayRename, mayDelete, mayLeave, mayArchive, archived, offered,
                ownerless);
    }

    /** The same, saying whether the caller may rename the campaign, delete it, leave it, and archive it. */
    public @NonNull SessionInfo withMay(boolean rename, boolean delete, boolean leave, boolean archive) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, gmName, rename, delete, leave, archive, archived, offered,
                ownerless);
    }

    /** The same, saying whether the campaign is offered to the caller. */
    public @NonNull SessionInfo withOffered(boolean toThem) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, gmName, mayRename, mayDelete, mayLeave, mayArchive, archived, toThem,
                ownerless);
    }

    /** The same, saying whether its owner left the campaign, which has none now. */
    public @NonNull SessionInfo withOwnerless(boolean hasNone) {
        return new SessionInfo(sessionId, sessionName, joinCode, participantId, displayName, role, rejoinKey, owner,
                asPlayer, imageId, gmName, mayRename, mayDelete, mayLeave, mayArchive, archived, offered, hasNone);
    }
}
