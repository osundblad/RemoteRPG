package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/**
 * A participant as everybody in the campaign sees them. {@code account}: a signed-in user rather than a guest;
 * {@code owner}: the user who owns the campaign; {@code admin}: an admin or superadmin of the server (see
 * AccessControl.md).
 */
public record ParticipantDto(UUID id, String displayName, Role role, Presence presence, boolean account,
                             boolean owner, boolean admin) {

    /**
     * The participant as they are now: {@code ownerUserId} is the campaign's owner, {@code admin} whether their user is
     * an admin or superadmin.
     */
    public static @NonNull ParticipantDto from(Participant p, Presence presence, UUID ownerUserId, boolean admin) {
        return new ParticipantDto(p.getId(), p.getDisplayName(), p.getRole(), presence, p.getUserId() != null,
                p.getUserId() != null && p.getUserId().equals(ownerUserId), admin);
    }

    /** Only who it is, e.g. for a presence change. */
    public static @NonNull ParticipantDto stub(UUID participantId, Presence presence) {
        return new ParticipantDto(participantId, null, null, presence, false, false, false);
    }
}
