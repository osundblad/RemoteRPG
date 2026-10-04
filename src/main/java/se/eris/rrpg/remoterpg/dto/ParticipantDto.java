package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

public record ParticipantDto(UUID id, String displayName, Role role, Presence presence) {

    public static ParticipantDto from(Participant p) {
        return from(p, Presence.DISCONNECTED);
    }

    public static ParticipantDto from(Participant p, Presence presence) {
        return new ParticipantDto(p.getId(), p.getDisplayName(), p.getRole(), presence);
    }
}
