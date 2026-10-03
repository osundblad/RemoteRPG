package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.UUID;

public record ParticipantDto(UUID id, String displayName, Role role) {

    public static ParticipantDto from(Participant p) {
        return new ParticipantDto(p.getId(), p.getDisplayName(), p.getRole());
    }
}
