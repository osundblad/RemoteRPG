package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

/**
 * A participant as everybody in the campaign sees them. {@code account}: a signed-in user rather than a guest;
 * {@code owner}: the user who owns the campaign (see AccessControl.md).
 */
public record ParticipantDto(UUID id, String displayName, Role role, Presence presence, boolean account,
                             boolean owner) {

    public static ParticipantDto from(Participant p, UUID ownerUserId) {
        return from(p, Presence.DISCONNECTED, ownerUserId);
    }

    public static ParticipantDto from(Participant p, Presence presence, UUID ownerUserId) {
        return new ParticipantDto(p.getId(), p.getDisplayName(), p.getRole(), presence, p.getUserId() != null,
                p.getUserId() != null && p.getUserId().equals(ownerUserId));
    }

    /** Only who it is, e.g. for a presence change. */
    public static ParticipantDto stub(UUID participantId, Presence presence) {
        return new ParticipantDto(participantId, null, null, presence, false, false);
    }
}
